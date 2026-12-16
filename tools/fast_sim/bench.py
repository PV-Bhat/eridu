"""Benchmark & differential parity suite for `tools.fast_sim` vs canonical `eridu.engine`."""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from eridu import bots as B
from tools.fast_sim import run_sim
from tools.fast_sim.compiler import _GLOBAL_EXPR_CACHE
from tools.run_game import PRESETS


def make_guild_hall_compound_machine() -> dict:
    """Dense Guild Hall + E-10 `for`-loop compounding bot.

    Reaches Castle L1 quickly, demolishes non-compounding bootstrap processors, then
    scales houses + farms + bakeries + woodlots + clay pits + kilns + guild halls via
    `for range` and `for buildings` loops (2,081 buildings at N=1; 21,223 at N=10 over 100d).
    """
    chain = [
        "farm", "bakery", "woodlot", "clay pit", "kiln",
        "guild hall", "flax field", "weavery", "joinery", "winery",
    ]
    return {
        "policies": {
            "set": [
                {"name": "pri", "when": True, "do": [["priority", chain]]},
                {
                    "name": "boot",
                    "when": ["<", ["castle_level"], 1],
                    "do": [
                        ["if", ["and", ["<", ["count_ge", "woodlot", 1], 1], ["can_afford", "woodlot", 1]], [["build", "woodlot"]]],
                        ["if", ["and", ["<", ["count_ge", "clay pit", 1], 1], ["can_afford", "clay pit", 1]], [["build", "clay pit"]]],
                        ["if", ["and", ["<", ["count_ge", "kiln", 1], 1], ["can_afford", "kiln", 1]], [["build", "kiln"]]],
                        ["if", ["and", ["<", ["count_ge", "house", 1], 6], ["can_afford", "house", 1]], [["build", "house"]]],
                        ["if", ["and", ["<", ["count_ge", "farm", 2], 1], [">=", ["count_ge", "house", 1], 5], ["can_afford", "farm", 2]], [["try", [["upgrade", "farm L1"]]]]],
                        ["if", ["and", ["<", ["count_ge", "bakery", 2], 1], [">=", ["count_ge", "farm", 2], 1], ["can_afford", "bakery", 2]], [["try", [["upgrade", "bakery L1"]]]]],
                        ["if", ["and", ["<", ["count_ge", "house", 1], 11], [">=", ["count_ge", "bakery", 2], 1], ["can_afford", "house", 1]], [["build", "house"]]],
                        ["if", ["and", ["<", ["count_ge", "flax field", 1], 1], [">=", ["count_ge", "house", 1], 9], ["can_afford", "flax field", 1]], [["build", "flax field"]]],
                        ["if", ["and", ["<", ["count_ge", "weavery", 1], 1], [">=", ["count_ge", "flax field", 1], 1], ["can_afford", "weavery", 1]], [["build", "weavery"]]],
                        ["if", ["and", ["<", ["count_ge", "joinery", 1], 1], [">=", ["count_ge", "weavery", 1], 1], ["can_afford", "joinery", 1]], [["build", "joinery"]]],
                        ["if", [">=", ["count_ge", "joinery", 1], 1], [
                            ["try", [["if", ["and", [">", ["castle_needs", "timber"], 0], [">", ["stock", "timber"], 4]], [["deliver", "castle", "timber", ["min", ["-", ["stock", "timber"], 4], ["castle_needs", "timber"]]]]]]],
                            ["try", [["if", ["and", [">", ["castle_needs", "bricks"], 0], [">", ["stock", "bricks"], 4]], [["deliver", "castle", "bricks", ["min", ["-", ["stock", "bricks"], 4], ["castle_needs", "bricks"]]]]]]],
                            ["try", [["if", ["and", [">", ["castle_needs", "bread"], 0], [">", ["-", ["stock", "bread"], ["house_need", "bread"]], 0]], [["deliver", "castle", "bread", ["min", ["-", ["stock", "bread"], ["house_need", "bread"]], ["castle_needs", "bread"]]]]]]],
                            ["try", [["if", ["and", [">", ["castle_needs", "cloth"], 0], [">", ["stock", "cloth"], 0]], [["deliver", "castle", "cloth", ["min", ["stock", "cloth"], ["castle_needs", "cloth"]]]]]]],
                            ["try", [["if", ["and", [">", ["castle_needs", "furniture"], 0], [">", ["stock", "furniture"], 0]], [["deliver", "castle", "furniture", ["min", ["stock", "furniture"], ["castle_needs", "furniture"]]]]]]],
                            ["try", [["if", ["and", [">", ["castle_needs", "coin"], 0], [">", ["coin"], 5]], [["deliver", "castle", "coin", ["min", ["-", ["coin"], 5], ["castle_needs", "coin"]]]]]]],
                        ]],
                    ],
                },
                {
                    "name": "grow",
                    "when": [">=", ["castle_level"], 1],
                    "do": [
                        ["if", [">", ["count", "joinery", 1], 0], [["try", [["demolish", "joinery L1"]]]]],
                        ["if", [">", ["count", "weavery", 1], 0], [["try", [["demolish", "weavery L1"]]]]],
                        ["if", [">", ["count", "flax field", 1], 0], [["try", [["demolish", "flax field L1"]]]]],
                        ["for", "i", ["range", 200], [
                            ["if", ["<=", ["actions_left"], 0], [["break"]]],
                            ["let", "h", ["count_ge", "house", 1]],
                            ["let", "f", ["count_ge", "farm", 1]],
                            ["let", "bk", ["count_ge", "bakery", 1]],
                            ["let", "w", ["count_ge", "woodlot", 1]],
                            ["let", "cp", ["count_ge", "clay pit", 1]],
                            ["let", "k", ["count_ge", "kiln", 1]],
                            ["let", "gh", ["count_ge", "guild hall", 1]],
                            ["let", "slots", ["+", 10, ["*", 2, ["+", ["var", "f"], ["var", "bk"], ["var", "w"], ["var", "cp"], ["var", "k"], ["var", "gh"]]]]],
                            ["if", ["<", ["*", 2, ["var", "h"]], ["+", 4, ["var", "slots"]]], [
                                ["if", ["and", ["<", ["var", "bk"], ["var", "f"]], ["can_afford", "bakery", 1]], [["build", "bakery"]], [
                                    ["if", ["and", ["<", ["+", 8, ["*", 4, ["var", "f"]]], ["+", 2, ["var", "h"]]], ["can_afford", "farm", 1]], [["build", "farm"]], [
                                        ["if", ["can_afford", "house", 1], [["build", "house"]], [["break"]]],
                                    ]],
                                ]],
                            ], [
                                ["if", ["<", ["var", "bk"], ["var", "f"]], [
                                    ["if", ["can_afford", "bakery", 1], [["build", "bakery"]], [["break"]]],
                                ], [
                                    ["if", ["<", ["+", 8, ["*", 4, ["var", "f"]]], ["+", 6, ["var", "h"]]], [
                                        ["if", ["can_afford", "farm", 1], [["build", "farm"]], [["break"]]],
                                    ], [
                                        ["if", ["<", ["var", "k"], ["var", "cp"]], [
                                            ["if", ["can_afford", "kiln", 1], [["build", "kiln"]], [["break"]]],
                                        ], [
                                            ["if", ["<", ["*", 2, ["var", "gh"]], ["var", "w"]], [
                                                ["if", ["can_afford", "guild hall", 1], [["build", "guild hall"]], [["break"]]],
                                            ], [
                                                ["if", ["<", ["var", "cp"], ["var", "w"]], [
                                                    ["if", ["can_afford", "clay pit", 1], [["build", "clay pit"]], [["break"]]],
                                                ], [
                                                    ["if", ["can_afford", "woodlot", 1], [["build", "woodlot"]], [["break"]]],
                                                ]],
                                            ]],
                                        ]],
                                    ]],
                                ]],
                            ]],
                        ]],
                        ["for", "b", ["buildings", "woodlot", 1], [
                            ["if", ["and", ["can_afford", "woodlot", 2], [">", ["coin"], 80], ["<", ["count_ge", "woodlot", 2], 4]], [["try", [["upgrade", ["var", "b"]]]]], [["break"]]],
                        ]],
                    ],
                },
            ]
        }
    }


def make_compound_decide(mach: dict):
    def decide(st, s, h):
        if st["day"] == 1:
            return {
                "actions": [["build", "house"], ["build", "house"], ["build", "woodlot"]],
                "sleep": {"until": "wake_policy"},
                "settings": {"wake_policy": None, "machine": mach},
            }
        return {"sleep": {"until": "wake_policy"}}
    return decide


def bench_case(label: str, seats: list[str], days: int, seed: int, switches: dict, make_decide):
    _GLOBAL_EXPR_CACHE.clear()
    st_cold, sc_cold, stats_cold = run_sim(seats, days, seed, switches, make_decide(seats), fast=True)
    st_warm, sc_warm, stats_warm = run_sim(seats, days, seed, switches, make_decide(seats), fast=True)
    st_canon, sc_canon, stats_canon = run_sim(seats, days, seed, switches, make_decide(seats), fast=False)

    assert sc_cold == sc_canon, f"{label}: cold daily_scores mismatch"
    assert sc_warm == sc_canon, f"{label}: warm daily_scores mismatch"
    assert json.dumps(st_cold, sort_keys=True) == json.dumps(st_canon, sort_keys=True), f"{label}: cold state mismatch"
    assert json.dumps(st_warm, sort_keys=True) == json.dumps(st_canon, sort_keys=True), f"{label}: warm state mismatch"

    spd_cold = stats_canon["elapsed_s"] / stats_cold["elapsed_s"]
    spd_warm = stats_canon["elapsed_s"] / stats_warm["elapsed_s"]
    print(
        f"{label:24s} | b={stats_warm['buildings']:6,} | wealth={stats_warm['final_wealth']:8,} | "
        f"canon={stats_canon['elapsed_s']:6.3f}s | fast(cold)={stats_cold['elapsed_s']:5.3f}s ({spd_cold:5.1f}x) | "
        f"fast(warm)={stats_warm['elapsed_s']:5.3f}s ({spd_warm:5.1f}x)"
    )


def main():
    sw = dict(PRESETS["castle"])

    def steward_factory(seats):
        bots = {s: B.StewardCastle(s) for s in seats}
        return lambda st, s, h: bots[s].decide(st)

    mach = make_guild_hall_compound_machine()

    for n in (1, 5, 10):
        bench_case(f"StewardCastle N={n:2d} 100d", [f"Agent-{i+1}" for i in range(n)], 100, 101, sw, steward_factory)
    for n in (1, 10):
        bench_case(
            f"CompoundBot   N={n:2d} 100d",
            [f"Agent-{i+1}" for i in range(n)],
            100,
            101,
            sw,
            lambda _seats: make_compound_decide(mach),
        )


if __name__ == "__main__":
    main()
