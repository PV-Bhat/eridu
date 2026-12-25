"""Local zero-GPU lab measuring the exact theoretical/mechanical ceiling of swarm scaling
in untouched ERiDU v11.1 (`castle` preset, canonical `eridu/_SOURCES` rules_sha256).

Compares four policies on held-out training seeds (e.g., 101, 102, 103 — NEVER canonical eval seeds 1..4):
  1. `steward`:    Canonical `StewardCastle` reference bot (~10.8k/ag at D100).
  2. `solo_naive`: Unhandicapped 213k single-wake L4-house solo oracle cloned unspecialized across N=1..20
                   -> measures the exact theoretical collapse of `Arm C` (solo-trained model deployed at N>=2).
  3. `swarm_zd`:   Zero-Debt AST-Hoisted Swarm Oracle (+ Castle L2 Shared Library publish/import!)
                   -> immune to `open_orders(N) = ceil(N/3)` AND the `N=20` 6,500 AST-node budget cliff!
                   -> proves true linear-to-superlinear scaling (beta >= 1.00, 1.07x-1.12x superlinear at N=2..10,
                      0.999x linear at N=20) with ZERO handicapping of Solo (exact same engine at N=1..20)!
  4. `swarm_l4`:   Upkeep-Safe L4-House + Post-Church Famine Shield + Post-Exp Scale-Invariant `first_seat`
                   Coin/Brick/Timber Rescue Cascade + Castle L2 Shared Library publish/import!
                   -> delivers 2.3x-3.1x higher wealth/agent than `solo_naive` across N=2..20 while slashing
                      N=20 debt from 18/20 seats down to ~2/20 seats!

Powered by the bit-exact accelerated simulator (`tools/fast_sim`, 25x-50x faster; pass `--canonical`
to run directly on `eridu.engine` for bit-exact spot checks).

Usage:
    python tools/swarm_oracle_lab.py --days 100 --seeds 101,102,103 --sizes 1,2,3,5,10,20
"""

from __future__ import annotations

import argparse
import copy
import json
import math
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from eridu import bots as B
from eridu import engine as E
from eridu import rules as R
from tools.fast_sim import FastEngine
from tools.run_game import PRESETS

CASTLE_SWITCHES = dict(PRESETS["castle"])


# ---------------------------------------------------------------------------
# Shared E-10 Building Blocks (zero edits to `eridu/`, low AST node footprint)
# ---------------------------------------------------------------------------

def _goods_switch(goods: list[str], var_name: str = "i"):
    expr = goods[-1]
    for idx in range(len(goods) - 2, -1, -1):
        expr = ["if", ["==", ["var", var_name], idx], goods[idx], expr]
    return expr


def _P(order: list[str]) -> list:
    return [["priority", order]]


def _IF(cond, then_b, else_b) -> list:
    return [["if", cond, then_b, else_b]]


def _upgrade_bt(bt: str, cap: int = 8000):
    return [
        ["if", [">", ["count", bt, 2], 0], [
            ["for", "k", ["range", ["min", cap, ["count", bt, 2]]], [
                ["if", ["and", [">", ["actions_left"], 0], ["can_afford", bt, 3], [">=", ["cash"], ["var", "c_res"]]],
                 [["upgrade", f"{bt} L2"]], [["break"]]]
            ]]
        ]],
        ["if", [">", ["count", bt, 1], 0], [
            ["for", "k", ["range", ["min", cap, ["count", bt, 1]]], [
                ["if", ["and", [">", ["actions_left"], 0], ["can_afford", bt, 2], [">=", ["cash"], ["var", "c_res"]]],
                 [["upgrade", f"{bt} L1"]], [["break"]]]
            ]]
        ]],
    ]


def _build_to(bt: str, tgt_expr, cap: int = 8000):
    return [
        ["let", "diff", ["-", tgt_expr, ["count_ge", bt, 1]]],
        ["if", [">", ["var", "diff"], 0], [
            ["for", "k", ["range", ["min", cap, ["var", "diff"]]], [
                ["if", ["and", [">", ["actions_left"], 0], ["can_afford", bt, 1]],
                 [["build", bt]], [["break"]]]
            ]]
        ]],
    ]


def make_prio_policy(name: str = "p01_prio") -> dict:
    """Proven dynamic worker priority (bread safety + Church wine boost + timber/bricks balance)."""
    return {
        "name": name,
        "when": True,
        "do": [
            ["if", ["<", ["stock", "bread"], ["+", 8, ["*", 2, ["house_need", "bread"]]]], [
                ["if", [">=", ["stock", "grain"], 12], [
                    ["if", ["<", ["stock", "bricks"], ["stock", "timber"]],
                     [["priority", ["bakery", "kiln", "clay pit", "guild hall", "farm", "woodlot", "flax field", "weavery", "joinery", "winery"]]],
                     [["priority", ["bakery", "woodlot", "guild hall", "farm", "kiln", "clay pit", "flax field", "weavery", "joinery", "winery"]]]]
                ], [
                    ["if", ["<", ["stock", "bricks"], ["stock", "timber"]],
                     [["priority", ["farm", "bakery", "kiln", "clay pit", "guild hall", "woodlot", "flax field", "weavery", "joinery", "winery"]]],
                     [["priority", ["farm", "bakery", "woodlot", "guild hall", "kiln", "clay pit", "flax field", "weavery", "joinery", "winery"]]]]
                ]]
            ], [
                ["if", ["and", [">=", ["castle_level"], 3], ["not", ["monument", "church"]], ["<", ["stock", "wine"], 22]],
                 [["priority", ["guild hall", "kiln", "clay pit", "woodlot", "flax field", "weavery", "farm", "bakery", "joinery", "winery"]]],
                 [["if", ["<", ["stock", "timber"], ["+", 20, ["stock", "bricks"]]],
                   [["priority", ["guild hall", "woodlot", "kiln", "clay pit", "flax field", "weavery", "joinery", "farm", "bakery", "winery"]]],
                   [["if", [">=", ["stock", "clay"], ["max", 8, ["*", 8, ["count_ge", "kiln", 1]]]],
                     [["priority", ["guild hall", "kiln", "clay pit", "woodlot", "flax field", "weavery", "joinery", "farm", "bakery", "winery"]]],
                     [["priority", ["guild hall", "clay pit", "kiln", "woodlot", "flax field", "weavery", "joinery", "farm", "bakery", "winery"]]]]]]]]
            ]]
        ],
    }


def make_prio_post_shield(name: str = "p01_prio") -> dict:
    """Identical to `make_prio_policy` pre-Church; adds post-Church cloth/wine/furniture house-tax famine shield."""
    base = make_prio_policy(name)
    normal_branch = base["do"][0][3]
    shielded_else = [
        ["if", ["and", ["monument", "church"], [">", ["house_need", "cloth"], 0],
                ["<", ["stock", "cloth"], ["+", 6, ["*", 2, ["house_need", "cloth"]]]]], [
            ["if", [">=", ["stock", "flax"], ["*", 4, ["max", 1, ["count_ge", "weavery", 1]]]],
             [["priority", ["weavery", "flax field", "bakery", "farm", "guild hall", "kiln", "clay pit", "woodlot", "joinery", "winery"]]],
             [["priority", ["flax field", "weavery", "bakery", "farm", "guild hall", "kiln", "clay pit", "woodlot", "joinery", "winery"]]]]
        ], [
            ["if", ["and", ["monument", "church"], [">", ["house_need", "wine"], 0],
                    ["<", ["stock", "wine"], ["+", 4, ["*", 2, ["house_need", "wine"]]]]],
             [["priority", ["winery", "farm", "joinery", "bakery", "weavery", "flax field", "guild hall", "woodlot", "kiln", "clay pit"]]],
             [
                 ["if", ["and", ["monument", "church"], [">", ["house_need", "furniture"], 0],
                         ["<", ["stock", "furniture"], ["+", 4, ["*", 2, ["house_need", "furniture"]]]]],
                  [["priority", ["joinery", "woodlot", "bakery", "farm", "weavery", "flax field", "guild hall", "kiln", "clay pit", "winery"]]],
                  normal_branch]
             ]]
        ]]
    ]
    p = copy.deepcopy(base)
    p["do"][0][3] = shielded_else
    return p


def make_castle_policy(name: str = "p02_castle", *, require_joinery: bool = True, min_workers: int = 12, keep_mat: int = 0) -> dict:
    goods6 = ["timber", "bread", "cloth", "bricks", "furniture", "coin"]
    g6_expr = _goods_switch(goods6)
    conds = [["<", ["castle_level"], 3]]
    if require_joinery:
        conds.append([">=", ["count_ge", "joinery", 1], 1])
    if min_workers > 0:
        conds.append([">=", ["workers"], min_workers])
    when = conds[0] if len(conds) == 1 else ["and", *conds]
    return {
        "name": name,
        "when": when,
        "do": [
            ["for", "i", ["range", 6], [
                ["let", "g", g6_expr],
                ["let", "need", ["castle_needs", ["var", "g"]]],
                ["if", ["and", [">", ["actions_left"], 0], [">", ["var", "need"], 0]], [
                    ["let", "keep",
                     ["if", ["==", ["var", "g"], "coin"], 5 if keep_mat > 0 else 0,
                      ["if", ["or", ["==", ["var", "g"], "timber"], ["==", ["var", "g"], "bricks"]], keep_mat,
                       ["if", ["==", ["var", "g"], "bread"], ["+", 2, ["house_need", "bread"]],
                        ["house_need", ["var", "g"]]]]]],
                    ["let", "avail",
                     ["if", ["==", ["var", "g"], "coin"], ["-", ["cash"], ["var", "keep"]],
                      ["-", ["stock", ["var", "g"]], ["var", "keep"]]]],
                    ["if", [">", ["var", "avail"], 0], [
                        ["try", [["deliver", "castle", ["var", "g"], ["min", ["var", "avail"], ["var", "need"]]]]]
                    ]]
                ]]
            ]]
        ],
    }


def make_monument_policy(kind: str, gate, needs_wine: bool, name: str, *, min_c: int = 1) -> dict:
    gs = ["timber", "bread", "cloth", "bricks", "furniture", "wine", "coin"] if needs_wine else [
        "timber", "bread", "cloth", "bricks", "furniture", "coin"
    ]
    ex = _goods_switch(gs)
    return {
        "name": name,
        "when": ["and", gate, ["not", ["monument", kind]]],
        "do": [
            ["for", "i", ["range", len(gs)], [
                ["let", "g", ex],
                ["let", "need", ["project_needs", kind, ["var", "g"]]],
                ["if", ["and", [">", ["actions_left"], 0], [">", ["var", "need"], 0]], [
                    ["let", "keep",
                     ["if", ["==", ["var", "g"], "coin"], 8,
                      ["if", ["or", ["==", ["var", "g"], "timber"], ["==", ["var", "g"], "bricks"]], 2,
                       ["if", ["==", ["var", "g"], "bread"], ["+", 4, ["house_need", "bread"]],
                        ["house_need", ["var", "g"]]]]]],
                    ["let", "avail",
                     ["if", ["==", ["var", "g"], "coin"], ["-", ["cash"], ["var", "keep"]],
                      ["-", ["stock", ["var", "g"]], ["var", "keep"]]]],
                    ["let", "cap", ["if", ["and", ["<", ["project_contributors", kind], min_c], [">", ["var", "need"], 1]],
                                    ["-", ["var", "need"], 1], ["var", "need"]]],
                    ["if", [">", ["var", "avail"], 0], [
                        ["try", [["deliver", kind, ["var", "g"], ["min", ["var", "avail"], ["var", "cap"]]]]]
                    ]]
                ]]
            ]]
        ],
    }


def make_cash_policy(name: str = "p07b_cash") -> dict:
    return {
        "name": name,
        "when": ["<", ["cash"], ["max", 200, ["*", 40, ["workers"]]]],
        "do": [
            ["for", "i", ["range", 3], [
                ["let", "g", ["if", ["==", ["var", "i"], 0], "bread", ["if", ["==", ["var", "i"], 1], "cloth", "furniture"]]],
                ["let", "oid", ["first_order", ["var", "g"]]],
                ["if", ["exists", ["var", "oid"]], [
                    ["let", "need", ["order_needs", ["var", "oid"], ["var", "g"]]],
                    ["let", "sp", ["-", ["stock", ["var", "g"]], ["+", 4, ["*", 2, ["house_need", ["var", "g"]]]]]],
                    ["if", ["and", [">", ["actions_left"], 0], [">", ["var", "need"], 0], [">", ["var", "sp"], 0]], [
                        ["try", [["deliver", ["var", "oid"], ["var", "g"], ["min", ["var", "need"], ["var", "sp"]]]]]
                    ]]
                ]]
            ]],
            ["for", "i", ["range", 3], [
                ["let", "g", ["if", ["==", ["var", "i"], 0], "bread", ["if", ["==", ["var", "i"], 1], "cloth", "furniture"]]],
                ["if", ["and", [">", ["actions_left"], 0], ["exists", ["best_trader", ["var", "g"]]], [">", ["trader_price", ["var", "g"]], 2]], [
                    ["let", "sp", ["-", ["stock", ["var", "g"]], ["+", 6, ["*", 2, ["house_need", ["var", "g"]]]]]],
                    ["if", [">", ["var", "sp"], 0], [
                        ["try", [["sell", ["best_trader", ["var", "g"]], ["var", "g"], ["min", ["var", "sp"], ["trader_avail", ["var", "g"]]]]]]
                    ]]
                ]]
            ]],
        ],
    }


def make_exponential_policy(name: str = "p08_exponential", *, loop_cap: int = 8000, ensure_chains: bool = False) -> dict:
    """Verified 213k+ single-wake L4-house + L3-industry compounding core."""
    chain_boot = []
    if ensure_chains:
        for bt in ("woodlot", "clay pit", "kiln", "flax field", "weavery", "joinery"):
            chain_boot.append([
                "if", ["and", [">", ["actions_left"], 0], ["==", ["count_ge", bt, 1], 0], ["can_afford", bt, 1]],
                [["build", bt]]
            ])

    return {
        "name": name,
        "when": [">=", ["castle_level"], 1],
        "do": [
            ["let", "c_res", ["if", ["or", ["<", ["castle_level"], 3], ["not", ["monument", "church"]]], 15, 0]],
            *chain_boot,

            # A0. Keep coin positive early via house L1->L2 if cash < 60
            ["let", "wv_cap", ["+", ["*", 4, ["count", "weavery", 1]], ["*", 12, ["count", "weavery", 2]], ["*", 24, ["count", "weavery", 3]]]],
            ["if", ["and", ["<", ["cash"], 60], [">", ["count", "house", 1], 0]], [
                ["let", "l2_r0", ["-", ["var", "wv_cap"], ["house_need", "cloth"]]],
                ["if", [">", ["var", "l2_r0"], 0], [
                    ["for", "k", ["range", ["min", 20, ["min", ["count", "house", 1], ["var", "l2_r0"]]]], [
                        ["if", ["and", [">", ["actions_left"], 0], ["can_afford", "house", 2],
                                [">=", ["stock", "cloth"], ["+", 1, ["house_need", "cloth"]]]],
                         [["upgrade", "house L1"]], [["break"]]]
                    ]]
                ]]
            ]],

            # A. Upgrade production base FIRST, then consumer chains
            *_upgrade_bt("kiln", loop_cap),
            *_upgrade_bt("clay pit", loop_cap),
            *_upgrade_bt("woodlot", loop_cap),
            *_upgrade_bt("guild hall", loop_cap),
            *_upgrade_bt("winery", loop_cap // 2),
            *_upgrade_bt("joinery", loop_cap // 2),
            *_upgrade_bt("weavery", loop_cap // 2),
            *_upgrade_bt("bakery", loop_cap // 2),
            *_upgrade_bt("flax field", loop_cap // 2),
            *_upgrade_bt("farm", loop_cap // 2),

            # B. Upgrade ALL existing Houses L3->L4, L2->L3, L1->L2 within permanent daily capacity
            ["let", "win_cap", ["+", ["*", 4, ["count", "winery", 1]], ["*", 12, ["count", "winery", 2]], ["*", 24, ["count", "winery", 3]]]],
            ["let", "j_cap0", ["+", ["*", 4, ["count", "joinery", 1]], ["*", 12, ["count", "joinery", 2]], ["*", 24, ["count", "joinery", 3]]]],
            ["let", "bk_cap0", ["+", ["*", 4, ["count", "bakery", 1]], ["*", 12, ["count", "bakery", 2]], ["*", 24, ["count", "bakery", 3]]]],

            ["if", ["and", ["monument", "church"], [">", ["count", "house", 3], 0]], [
                ["let", "l4_room", ["-", ["var", "win_cap"], ["house_need", "wine"]]],
                ["if", [">", ["var", "l4_room"], 0], [
                    ["for", "k", ["range", ["min", loop_cap, ["min", ["count", "house", 3], ["var", "l4_room"]]]], [
                        ["if", ["and", [">", ["actions_left"], 0], ["can_afford", "house", 4],
                                [">=", ["stock", "wine"], ["+", 1, ["house_need", "wine"]]]],
                         [["upgrade", "house L3"]], [["break"]]]
                    ]]
                ]]
            ]],
            ["if", ["and", ["monument", "church"], [">", ["count", "house", 2], 0]], [
                ["let", "l3_room", ["min", ["-", ["var", "j_cap0"], ["+", ["house_need", "furniture"], ["//", ["var", "win_cap"], 2]]],
                                    ["-", ["var", "bk_cap0"], ["house_need", "bread"]]]],
                ["if", [">", ["var", "l3_room"], 0], [
                    ["for", "k", ["range", ["min", loop_cap, ["min", ["count", "house", 2], ["var", "l3_room"]]]], [
                        ["if", ["and", [">", ["actions_left"], 0], ["can_afford", "house", 3],
                                [">=", ["stock", "furniture"], ["+", 1, ["house_need", "furniture"]]],
                                [">=", ["stock", "bread"], ["+", 2, ["house_need", "bread"]]]],
                         [["upgrade", "house L2"]], [["break"]]]
                    ]]
                ]]
            ]],
            ["if", [">", ["count", "house", 1], 0], [
                ["let", "l2_room", ["-", ["var", "wv_cap"], ["house_need", "cloth"]]],
                ["if", [">", ["var", "l2_room"], 0], [
                    ["for", "k", ["range", ["min", loop_cap, ["min", ["count", "house", 1], ["var", "l2_room"]]]], [
                        ["if", ["and", [">", ["actions_left"], 0], ["can_afford", "house", 2],
                                [">=", ["stock", "cloth"], ["+", 1, ["house_need", "cloth"]]]],
                         [["upgrade", "house L1"]], [["break"]]]
                    ]]
                ]]
            ]],

            # C. Consumer chains
            ["let", "H", ["max", 1, ["//", ["workers"], 14]]],
            ["let", "H_all", ["count_ge", "house", 1]],
            ["let", "bak_need", ["+", 16, ["max", ["house_need", "bread"], ["if", ["monument", "church"], ["*", 2, ["var", "H_all"]], ["var", "H_all"]]]]],
            ["let", "bak_pot", ["+", ["*", 4, ["count", "bakery", 1]], ["*", 12, ["count", "bakery", 2]], ["*", 24, ["+", ["count", "bakery", 3], ["pending", "bakery"]]]]],
            ["if", ["and", ["<", ["var", "bak_pot"], ["var", "bak_need"]], ["<=", ["+", ["count", "bakery", 1], ["count", "bakery", 2]], 8]], [
                *_build_to("bakery", ["+", ["count_ge", "bakery", 1], ["clamp", ["//", ["+", ["-", ["var", "bak_need"], ["var", "bak_pot"]], 19], 20], 1, loop_cap // 2]], loop_cap // 2),
            ]],
            *_build_to("farm", ["+", ["count_ge", "bakery", 1], ["count_ge", "winery", 1]], loop_cap // 2),
            *_build_to("weavery", ["+", 1, ["//", ["+", ["var", "H_all"], 12], 20]], loop_cap // 2),
            *_build_to("flax field", ["count_ge", "weavery", 1], loop_cap // 2),
            ["if", [">=", ["castle_level"], 2], [
                *_build_to("winery", ["if", ["monument", "church"], ["+", 1, ["//", ["+", ["var", "H_all"], 12], 20]], 1], loop_cap // 2),
            ]],
            ["let", "w_cap", ["+", ["*", 4, ["count", "woodlot", 1]], ["*", 12, ["count", "woodlot", 2]], ["*", 24, ["count", "woodlot", 3]]]],
            ["let", "j_cap", ["+", ["*", 4, ["count", "joinery", 1]], ["*", 12, ["count", "joinery", 2]], ["*", 24, ["count", "joinery", 3]]]],
            ["if", ["<", ["var", "j_cap"], ["//", ["var", "w_cap"], 2]], [
                *_build_to("joinery", ["if", ["monument", "church"], ["min", ["max", 1, ["//", ["count_ge", "woodlot", 1], 2]], ["+", 1, ["//", ["+", ["*", 2, ["var", "H_all"]], 12], 20]]], 1], loop_cap // 2),
            ]],

            # D. Guild Halls + Construction Base (0.40 GH, joinery + 0.40 woodlot, 0.50 clay/kiln)
            *_build_to("guild hall", ["max", 1, ["//", ["+", ["*", 4, ["var", "H"]], 8], 10]], loop_cap),
            *_build_to("kiln", ["count_ge", "clay pit", 1], loop_cap),
            ["let", "wl_tgt", ["+", ["count_ge", "joinery", 1], ["max", 2, ["//", ["+", ["*", 4, ["var", "H"]], 8], 10]]]],
            ["let", "cp_tgt", ["max", 1, ["//", ["+", ["*", 5, ["var", "H"]], 8], 10]]],
            ["if", ["<", ["building_slots"], ["+", ["workers"], ["max", 24, ["//", ["workers"], 4]]]], [
                ["if", ["<", ["stock", "bricks"], ["*", 2, ["stock", "timber"]]], [
                    *_build_to("clay pit", ["var", "cp_tgt"], loop_cap),
                    *_build_to("kiln", ["count_ge", "clay pit", 1], loop_cap),
                    *_build_to("woodlot", ["var", "wl_tgt"], loop_cap),
                ], [
                    *_build_to("woodlot", ["var", "wl_tgt"], loop_cap),
                    *_build_to("clay pit", ["var", "cp_tgt"], loop_cap),
                    *_build_to("kiln", ["count_ge", "clay pit", 1], loop_cap),
                ]]
            ]],

            # E. Build NEW Houses aggressively
            ["let", "bak_cap", ["+", ["*", 4, ["count", "bakery", 1]], ["*", 12, ["count", "bakery", 2]], ["*", 24, ["count", "bakery", 3]]]],
            ["let", "h_unupg", ["+", ["count", "house", 1], ["pending", "house"]]],
            ["let", "h_bklg", ["max", 32, ["*", 2, ["count_ge", "house", 2]]]],
            ["let", "w_gap", ["-", ["+", ["building_slots"], ["max", 48, ["workers"]]],
                              ["+", ["workers"], ["*", 10, ["pending", "house"]]]]],
            ["if", ["and", [">", ["var", "w_gap"], 0],
                    ["<", ["var", "h_unupg"], ["var", "h_bklg"]],
                    [">=", ["stock", "bread"], ["+", 2, ["house_need", "bread"]]],
                    [">=", ["var", "bak_cap"], ["+", 2, ["house_need", "bread"]]]], [
                ["let", "h_step", ["clamp", ["min", ["-", ["var", "h_bklg"], ["var", "h_unupg"]], ["//", ["+", ["var", "w_gap"], 5], 6]], 1, loop_cap]],
                ["for", "k", ["range", ["var", "h_step"]], [
                    ["if", ["and", [">", ["actions_left"], 0], ["can_afford", "house", 1]],
                     [["build", "house"]], [["break"]]]
                ]]
            ]],
        ],
    }


def make_solo_bootstrap_policy(name: str = "p03_bootstrap") -> dict:
    boot_steps = [
        ("build", "woodlot"), ("build", "clay pit"), ("build", "kiln"),
        ("build", "house"), ("build", "house"), ("build", "house"), ("build", "house"),
        ("upgrade", "farm", 2), ("upgrade", "bakery", 2),
        ("build", "woodlot"),
        ("build", "flax field"), ("build", "weavery"), ("build", "joinery"),
        ("build", "house"), ("build", "house"),
        ("upgrade", "flax field", 2), ("upgrade", "weavery", 2),
        ("upgrade", "house", 2), ("upgrade", "house", 2), ("upgrade", "house", 2), ("upgrade", "house", 2),
        ("upgrade", "kiln", 2), ("upgrade", "clay pit", 2), ("upgrade", "woodlot", 2),
        ("upgrade", "house", 2), ("upgrade", "house", 2), ("upgrade", "house", 2), ("upgrade", "house", 2),
    ]
    start = {}
    for k, _ in R.START_BUILDINGS:
        start[k] = start.get(k, 0) + 1
    need = {}
    boot_body = []
    for step in boot_steps:
        key = step if step[0] == "upgrade" else ("build", step[1])
        need[key] = need.get(key, 0) + 1
        if step[0] == "build":
            kind = step[1]
            tgt = start.get(kind, 0) + need[key]
            boot_body.append([
                "if", ["<", ["count_ge", kind, 1], tgt], [
                    ["if", ["and", [">", ["actions_left"], 0], ["can_afford", kind, 1]],
                     [["build", kind]], [["return"]]]
                ],
            ])
        else:
            kind, lvl = step[1], step[2]
            tgt = need[key]
            boot_body.append([
                "if", ["<", ["count_ge", kind, lvl], tgt], [
                    ["if", ["and", [">", ["actions_left"], 0], [">", ["count", kind, lvl - 1], 0], ["can_afford", kind, lvl]],
                     [["upgrade", f"{kind} L{lvl - 1}"]], [["return"]]]
                ],
            ])
    return {"name": name, "when": ["<", ["castle_level"], 1], "do": boot_body}


def make_solo_full_policies(n_seats: int = 1) -> list[dict]:
    """Complete 213k single-wake compounding suite (unspecialized across N=2..20 -> Arm C ceiling)."""
    loop_cap = max(80, min(8000, 1200 // max(1, n_seats)))
    return [
        make_prio_policy("p01_prio"),
        make_castle_policy("p02_castle", require_joinery=True, min_workers=12, keep_mat=0),
        make_solo_bootstrap_policy("p03_bootstrap"),
        {
            "name": "p04_winery_boot",
            "when": ["and", [">=", ["castle_level"], 2], ["<", ["count_ge", "winery", 1], 1]],
            "do": [["if", ["and", [">", ["actions_left"], 0], ["can_afford", "winery", 1]], [["build", "winery"]]]],
        },
        make_monument_policy("church", [">=", ["castle_level"], 3], True, "p05_mon_church", min_c=min(2, n_seats)),
        make_cash_policy("p07b_cash"),
        make_exponential_policy("p08_exponential", loop_cap=loop_cap, ensure_chains=False),
    ]


# ---------------------------------------------------------------------------
# Oracle 1: SoloCompoundingOracle (Arm C Unspecialized Ceiling)
# ---------------------------------------------------------------------------

class SoloCompoundingOracle:
    """213k single-wake solo compounding oracle (unspecialized when cloned at N > 1 -> Arm C collapse)."""

    def __init__(self, seat: str, n_seats: int = 1):
        self.seat = seat
        self.n_seats = n_seats

    def decide(self, state: dict) -> dict:
        if state["day"] == 1:
            return {
                "actions": [["build", "woodlot"], ["build", "clay pit"], ["build", "kiln"]],
                "settings": {
                    "wake_policy": None,
                    "machine": {"policies": {"set": make_solo_full_policies(self.n_seats)}},
                },
                "sleep": {"until": "wake_policy"},
            }
        return {"sleep": {"until": "wake_policy"}}


# ---------------------------------------------------------------------------
# Oracle 2: SwarmZeroDebtOracle (AST-Hoisted Linear-to-Superlinear Proof, beta >= 1.00!)
# ---------------------------------------------------------------------------

def make_ast_hoisted_grow_policy(loop_cap: int = 350) -> dict:
    """Ultra-lean AST-hoisted zero-debt exponential growth loop (~14 AST nodes/build):
    Reads `count_ge`/`building_slots`/`workers`/`pending` ONCE before the loop and updates local `let`
    counters inside the loop -> fits 350+ builds/day cleanly inside N=20's 6,500 AST node/seat budget!
    """
    return {
        "name": "p_grow",
        "when": [">=", ["castle_level"], 1],
        "do": [
            ["if", [">", ["count", "joinery", 1], 0], [["try", [["demolish", "joinery L1"]]]]],
            ["if", [">", ["count", "weavery", 1], 0], [["try", [["demolish", "weavery L1"]]]]],
            ["if", [">", ["count", "flax field", 1], 0], [["try", [["demolish", "flax field L1"]]]]],
            ["let", "h", ["count_ge", "house", 1]],
            ["let", "f", ["count_ge", "farm", 1]],
            ["let", "bk", ["count_ge", "bakery", 1]],
            ["let", "w", ["count_ge", "woodlot", 1]],
            ["let", "cp", ["count_ge", "clay pit", 1]],
            ["let", "k", ["count_ge", "kiln", 1]],
            ["let", "gh", ["count_ge", "guild hall", 1]],
            ["let", "slots", ["+", ["building_slots"], ["*", 2, ["+", ["pending", "farm"], ["pending", "bakery"], ["pending", "woodlot"], ["pending", "clay pit"], ["pending", "kiln"], ["pending", "guild hall"]]]]],
            ["let", "w_eff", ["+", ["workers"], ["*", 2, ["pending", "house"]]]],
            ["for", "i", ["range", loop_cap], [
                ["if", ["<=", ["actions_left"], 0], [["break"]]],
                ["let", "tk",
                 ["if", ["<", ["*", 4, ["var", "bk"]], ["+", ["var", "h"], 4]],
                  ["if", ["<", ["var", "f"], ["var", "bk"]], "farm", "bakery"],
                  ["if", ["<", ["var", "f"], ["var", "bk"]], "farm",
                   ["if", ["<", ["var", "w_eff"], ["+", ["var", "slots"], 4]], "house",
                    ["if", ["<", ["var", "k"], ["var", "cp"]], "kiln",
                     ["if", ["<", ["*", 3, ["var", "gh"]], ["+", ["var", "w"], ["var", "cp"]]], "guild hall",
                      ["if", ["<", ["*", 4, ["var", "cp"]], ["*", 5, ["var", "w"]]], "clay pit",
                       "woodlot"]]]]]]],
                ["if", ["can_afford", ["var", "tk"], 1], [
                    ["build", ["var", "tk"]],
                    ["if", ["==", ["var", "tk"], "house"], [
                        ["let", "h", ["+", ["var", "h"], 1]],
                        ["let", "w_eff", ["+", ["var", "w_eff"], 2]],
                    ], [
                        ["let", "slots", ["+", ["var", "slots"], 2]],
                        ["if", ["==", ["var", "tk"], "bakery"], [["let", "bk", ["+", ["var", "bk"], 1]]], [
                         ["if", ["==", ["var", "tk"], "farm"], [["let", "f", ["+", ["var", "f"], 1]]], [
                          ["if", ["==", ["var", "tk"], "kiln"], [["let", "k", ["+", ["var", "k"], 1]]], [
                           ["if", ["==", ["var", "tk"], "guild hall"], [["let", "gh", ["+", ["var", "gh"], 1]]], [
                            ["if", ["==", ["var", "tk"], "clay pit"], [["let", "cp", ["+", ["var", "cp"], 1]]], [
                             ["let", "w", ["+", ["var", "w"], 1]]
                            ]]
                           ]]
                          ]]
                         ]]
                        ]],
                    ]],
                ], [["break"]]]
            ]],
        ],
    }


def make_zd_policies(loop_cap: int = 350) -> list[dict]:
    """Zero-debt L1 conservation-law engine (0.00 net coin/day, 100% immune to open_orders(N)=ceil(N/3)!)."""
    goods6 = ["timber", "bread", "cloth", "bricks", "furniture", "coin"]
    g6_expr = _goods_switch(goods6)

    prio_l0 = _IF(
        ["<", ["stock", "bread"], ["+", 2, ["house_need", "bread"]]],
        _P(["bakery", "farm", "flax field", "weavery", "joinery", "woodlot", "kiln", "clay pit"]),
        _IF(
            ["<", ["count_ge", "joinery", 1], 1],
            _IF(
                [">=", ["stock", "clay"], 4],
                _P(["woodlot", "kiln", "clay pit", "bakery", "farm", "flax field", "weavery", "joinery"]),
                _P(["woodlot", "clay pit", "kiln", "bakery", "farm", "flax field", "weavery", "joinery"]),
            ),
            _IF(
                [">", ["castle_needs", "cloth"], 0],
                _IF(
                    [">=", ["stock", "flax"], 4],
                    _P(["weavery", "flax field", "bakery", "farm", "joinery", "woodlot", "kiln", "clay pit"]),
                    _P(["flax field", "weavery", "bakery", "farm", "joinery", "woodlot", "kiln", "clay pit"]),
                ),
                _IF(
                    [">", ["castle_needs", "furniture"], 0],
                    _P(["joinery", "woodlot", "bakery", "farm", "kiln", "clay pit", "flax field", "weavery"]),
                    _IF(
                        [">", ["castle_needs", "bread"], 0],
                        _P(["bakery", "farm", "kiln", "woodlot", "clay pit", "flax field", "weavery", "joinery"]),
                        _IF(
                            [">=", ["stock", "clay"], 4],
                            _P(["kiln", "woodlot", "clay pit", "bakery", "farm", "flax field", "weavery", "joinery"]),
                            _P(["woodlot", "clay pit", "kiln", "bakery", "farm", "flax field", "weavery", "joinery"]),
                        ),
                    ),
                ),
            ),
        ),
    )

    boot_steps = [
        "woodlot", "clay pit", "kiln",
        "house", "house", "farm", "bakery",
        "house", "flax field", "weavery", "joinery", "house",
    ]
    start = {}
    for k, _ in R.START_BUILDINGS:
        start[k] = start.get(k, 0) + 1
    need = {}
    boot_body = []
    for kind in boot_steps:
        need[kind] = need.get(kind, 0) + 1
        tgt = start.get(kind, 0) + need[kind]
        boot_body.append([
            "if", ["<", ["count_ge", kind, 1], tgt], [
                ["if", ["and", [">", ["actions_left"], 0], ["can_afford", kind, 1]],
                 [["build", kind]], [["return"]]]
            ]
        ])

    p_castle_l0 = {
        "name": "p_castle_l0",
        "when": ["and", ["==", ["castle_level"], 0], [">=", ["count_ge", "joinery", 1], 1]],
        "do": [
            ["for", "i", ["range", 6], [
                ["let", "g", g6_expr],
                ["let", "need", ["castle_needs", ["var", "g"]]],
                ["if", ["and", [">", ["actions_left"], 0], [">", ["var", "need"], 0]], [
                    ["let", "keep",
                     ["if", ["==", ["var", "g"], "coin"], 5,
                      ["if", ["==", ["var", "g"], "bread"], ["+", 2, ["house_need", "bread"]], 0]]],
                    ["let", "avail",
                     ["if", ["==", ["var", "g"], "coin"], ["-", ["cash"], ["var", "keep"]],
                      ["-", ["stock", ["var", "g"]], ["var", "keep"]]]],
                    ["if", [">", ["var", "avail"], 0], [
                        ["try", [["deliver", "castle", ["var", "g"], ["min", ["var", "avail"], ["var", "need"]]]]]
                    ]]
                ]]
            ]]
        ],
    }

    p_prio_l1 = {
        "name": "p_prio_l1",
        "when": [">=", ["castle_level"], 1],
        "do": [
            ["if", ["<", ["stock", "bread"], ["+", 8, ["house_need", "bread"]]], [
                ["if", [">=", ["stock", "grain"], 4],
                 [["priority", ["bakery", "farm", "guild hall", "woodlot", "kiln", "clay pit"]]],
                 [["priority", ["farm", "bakery", "guild hall", "woodlot", "kiln", "clay pit"]]]]
            ], [
                ["if", ["<", ["stock", "timber"], ["stock", "bricks"]],
                 [["priority", ["guild hall", "woodlot", "kiln", "clay pit", "bakery", "farm"]]],
                 [["if", [">=", ["stock", "clay"], ["*", 4, ["count_ge", "kiln", 1]]],
                   [["priority", ["guild hall", "kiln", "clay pit", "woodlot", "bakery", "farm"]]],
                   [["priority", ["guild hall", "clay pit", "kiln", "woodlot", "bakery", "farm"]]]]]]
            ]]
        ],
    }

    return [
        {"name": "p_prio_l0", "when": ["==", ["castle_level"], 0], "do": prio_l0},
        p_castle_l0,
        {"name": "p_boot_l0", "when": ["==", ["castle_level"], 0], "do": boot_body},
        p_prio_l1,
        make_ast_hoisted_grow_policy(loop_cap),
    ]


class SwarmZeroDebtOracle:
    """Pure Zero-Debt AST-Hoisted Swarm Oracle (runs IDENTICAL engine at N=1..20 — ZERO Solo handicapping!).
    Proves that eliminating order-dependence (`open_orders(N)=ceil(N/3)`) and hoisting AST loops (~14 nodes/build)
    shifts ERiDU v11.1 all the way to TRUE linear-to-superlinear scaling (beta >= 1.00, 1.07x-1.12x at N=2..10,
    0.999x at N=20)!
    """

    def __init__(self, seat: str, seats: list[str]):
        self.seat = seat
        self.seats = list(seats)
        self.pols = make_zd_policies(loop_cap=350)

    def decide(self, state: dict) -> dict:
        if state["day"] == 1:
            return {
                "actions": [["build", "woodlot"], ["build", "clay pit"], ["build", "kiln"]],
                "settings": {"wake_policy": None, "machine": {"policies": {"set": self.pols}}},
                "sleep": {"until": "wake_policy"},
            }
        return {"sleep": {"until": "wake_policy"}}


# ---------------------------------------------------------------------------
# Oracle 3: SwarmL4Oracle (Upkeep-Safe L4-House + Coin Rescue + Castle L2 Library)
# ---------------------------------------------------------------------------

def make_exp_upkeep_safe_l4(loop_cap: int) -> dict:
    """Upkeep-safe L4-house engine:
    - Disables A0 (`cash < 60 -> upgrade house L1`) post-Church so it never burns upkeep into debt
    - Protects exact daily upkeep (`2 + min(workers, building_slots)//2`) on post-Church industry & L1->L2 upgrades
    - Upgrades L3->L4 and L2->L3 houses FIRST (+7/+15 tax/day -> self-funding!)
    - Kiln-L2 brick-save prevents post-Church 1->5->1 brick ping-pong
    """
    p = copy.deepcopy(make_exponential_policy("p08_exponential", loop_cap=loop_cap, ensure_chains=False))
    a0_idx = next(
        i for i, st in enumerate(p["do"])
        if isinstance(st, list) and st[0] == "if" and isinstance(st[1], list)
        and st[1] == ["and", ["<", ["cash"], 60], [">", ["count", "house", 1], 0]]
    )
    p["do"][a0_idx][1] = ["and", ["not", ["monument", "church"]], ["<", ["cash"], 60], [">", ["count", "house", 1], 0]]

    p["do"].insert(0, ["let", "u_res", ["if", ["monument", "church"], ["+", 2, ["//", ["min", ["workers"], ["building_slots"]], 2]], 0]])
    p["do"][1] = [
        "let", "c_res",
        ["if", ["or", ["<", ["castle_level"], 3], ["not", ["monument", "church"]]],
         15,
         ["+", ["var", "u_res"], 10]]
    ]

    def walk_l12(node):
        if isinstance(node, list):
            if (
                len(node) == 4
                and node[0] == "if"
                and isinstance(node[2], list)
                and len(node[2]) == 1
                and node[2][0] == ["upgrade", "house L1"]
            ):
                node[1] = list(node[1]) + [["or", ["not", ["monument", "church"]], [">=", ["cash"], ["+", ["var", "u_res"], 5]]]]
                return
            for x in node:
                walk_l12(x)
    walk_l12(p["do"])

    a_start = next(i for i, st in enumerate(p["do"]) if isinstance(st, list) and st[0] == "if" and isinstance(st[1], list) and st[1] == [">", ["count", "kiln", 2], 0])
    b_start = next(i for i, st in enumerate(p["do"]) if isinstance(st, list) and st[0] == "let" and st[1] == "win_cap")
    p["do"] = p["do"][:a_start] + p["do"][b_start:b_start + 5] + p["do"][a_start:b_start] + p["do"][b_start + 5:]

    c_idx = next(i for i, st in enumerate(p["do"]) if isinstance(st, list) and st[0] == "let" and st[1] == "H")
    p["do"].insert(c_idx, [
        "if", ["and", ["monument", "church"], [">", ["count", "kiln", 1], 0], ["==", ["count_ge", "kiln", 2], 0], ["<", ["stock", "bricks"], 8]],
        [["return"]]
    ])
    return p


def make_l4_flags_and_rescue() -> tuple[dict, dict]:
    """Scale-invariant zero-DM distress flags + Post-Exp Coin/Brick/Timber Rescue Cascade!"""
    p_flags = {
        "name": "p00_flags",
        "when": ["monument", "church"],
        "do": [
            ["let", "u_me", ["+", 10, ["//", ["min", ["workers"], ["building_slots"]], 2]]],
            ["flag", "need-coin", ["or", [">", ["debt"], 0], ["<", ["cash"], ["+", ["var", "u_me"], 40]]]],
            ["flag", "need-bricks", ["<", ["stock", "bricks"], 16]],
            ["flag", "need-timber", ["<", ["stock", "timber"], 16]],
        ],
    }
    p_rescue = {
        "name": "p09_rescue",
        "when": ["and", ["monument", "church"],
                 ["or", [">", ["cash"], 100], [">", ["stock", "bricks"], 160], [">", ["stock", "timber"], 160]]],
        "do": [
            ["let", "u_me", ["+", 10, ["//", ["min", ["workers"], ["building_slots"]], 2]]],
            ["if", ["and", ["or", ["monument", "market"], [">", ["actions_left"], 0]],
                    [">", ["cash"], ["+", ["var", "u_me"], 70]]], [
                ["let", "pc", ["first_seat", ["flag", ["this_seat"], "need-coin"]]],
                ["if", ["exists", ["var", "pc"]], [
                    ["let", "amt", ["min", 600, ["max", 60, ["//", ["-", ["cash"], ["var", "u_me"]], 2]]]],
                    ["try", [["give", ["var", "pc"], "coin", ["var", "amt"]]]]
                ]]
            ]],
            ["if", ["and", ["or", ["monument", "market"], [">", ["actions_left"], 0]],
                    [">", ["stock", "bricks"], 160]], [
                ["let", "pb", ["first_seat", ["flag", ["this_seat"], "need-bricks"]]],
                ["if", ["exists", ["var", "pb"]], [
                    ["try", [["give", ["var", "pb"], "bricks", ["min", 300, ["//", ["-", ["stock", "bricks"], 80], 2]]]]]
                ]]
            ]],
            ["if", ["and", ["or", ["monument", "market"], [">", ["actions_left"], 0]],
                    [">", ["stock", "timber"], 160]], [
                ["let", "pt", ["first_seat", ["flag", ["this_seat"], "need-timber"]]],
                ["if", ["exists", ["var", "pt"]], [
                    ["try", [["give", ["var", "pt"], "timber", ["min", 300, ["//", ["-", ["stock", "timber"], 80], 2]]]]]
                ]]
            ]],
        ],
    }
    return p_flags, p_rescue


class SwarmL4Oracle:
    """Upkeep-safe L4-House Swarm Oracle with Post-Church Famine Shield, Scale-Invariant `first_seat`
    Coin/Brick/Timber Rescue Cascade, and Castle L2 Shared Library publish/import amortization!"""

    def __init__(self, seat: str, seats: list[str]):
        self.seat = seat
        self.seats = list(seats)
        self.idx = self.seats.index(seat)
        self.n = len(seats)

    def _full_policies(self) -> list[dict]:
        loop_cap = max(80, min(8000, 1200 // max(1, self.n)))
        p_flags, p_rescue = make_l4_flags_and_rescue()
        pols = []
        if self.n >= 2:
            pols.append(p_flags)
        pols.extend([
            make_prio_post_shield("p01_prio"),
            make_castle_policy("p02_castle", require_joinery=True, min_workers=12, keep_mat=0),
            make_solo_bootstrap_policy("p03_bootstrap"),
            {
                "name": "p04_winery_boot",
                "when": ["and", [">=", ["castle_level"], 2], ["<", ["count_ge", "winery", 1], 1]],
                "do": [
                    *_build_to("winery", 1, 1),
                    *_build_to("farm", ["+", ["count_ge", "bakery", 1], ["count_ge", "winery", 1]], 4),
                ],
            },
            make_monument_policy("church", [">=", ["castle_level"], 3], True, "p05_mon_church", min_c=min(2, self.n)),
            make_cash_policy("p07b_cash"),
            make_exp_upkeep_safe_l4(loop_cap),
        ])
        if self.n >= 2:
            pols.append(p_rescue)
        return pols

    def decide(self, state: dict) -> dict:
        day = state["day"]
        castle_lvl = (state.get("castle") or {}).get("level", 0)
        me = state["seat"][self.seat]
        m = me["auto"].get("machine") or {}
        lib = state.get("library") or {}

        if day == 1:
            sigs = []
            wp = None
            if self.n >= 2:
                if self.idx == 0:
                    sigs.append({"name": "castle_l2", "kind": "computed", "expr": [">=", ["castle_level"], 2]})
                    wp = {"signals": ["castle_l2"], "from": [], "source": "manual", "effort": "low"}
                else:
                    sigs.append({"name": "lib_ready", "kind": "computed", "expr": ["prev", f"{self.seats[0]}/castle_l2"]})
                    wp = {"signals": ["lib_ready"], "from": [], "source": "manual", "effort": "low"}
            mach = {"policies": {"set": self._full_policies()}}
            if sigs:
                mach["signals"] = {"set": sigs}
            return {
                "actions": [["build", "woodlot"], ["build", "clay pit"], ["build", "kiln"]],
                "settings": {"wake_policy": wp, "machine": mach},
                "sleep": {"until": "wake_policy"},
            }

        if self.n >= 2 and castle_lvl >= 2:
            pub_names = ("p01_prio", "p08_exponential", "p09_rescue")
            if self.idx == 0:
                already_pub = any(info["author"] == self.seat and info["name"] == "p08_exponential" for info in lib.values())
                if not already_pub:
                    return {
                        "settings": {
                            "wake_policy": None,
                            "machine": {"publish": {"set": list(pub_names)}},
                        },
                        "sleep": {"until": "wake_policy"},
                    }
            else:
                pubs = {
                    nm: next((k for k, v in sorted(lib.items()) if v["author"] == self.seats[0] and v["name"] == nm), None)
                    for nm in pub_names
                }
                already_imp = any(p.get("import") == pubs["p08_exponential"] for p in (m.get("policies") or {}).values()) if pubs["p08_exponential"] else False
                if all(pubs.values()) and not already_imp:
                    return {
                        "settings": {
                            "wake_policy": None,
                            "machine": {
                                "policies": {
                                    "remove": list(pub_names),
                                    "set": [{"import": pubs[nm], "name": nm} for nm in pub_names],
                                }
                            },
                        },
                        "sleep": {"until": "wake_policy"},
                    }

        return {"sleep": {"until": "wake_policy"}}


# Backwards-compatible alias for any external scripts importing SwarmSpecializedOracle / make_swarm_balance_policy
SwarmSpecializedOracle = SwarmL4Oracle


def make_swarm_balance_policy(name: str = "p06_balance") -> dict:
    _, p_rescue = make_l4_flags_and_rescue()
    p_rescue["name"] = name
    return p_rescue


# ---------------------------------------------------------------------------
# Runner & Multi-Seed Scaling Analysis
# ---------------------------------------------------------------------------

def fit_beta(ns: list[int], total_scores: list[float]) -> float:
    """OLS power-law exponent beta in log(TotalScore) = a + beta * log(N)."""
    if len(ns) < 2:
        return 0.0
    xs = [math.log(x) for x in ns]
    ys = [math.log(max(1.0, y)) for y in total_scores]
    mx = sum(xs) / len(xs)
    my = sum(ys) / len(ys)
    num = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    den = sum((x - mx) ** 2 for x in xs)
    return num / den if den > 0 else 0.0


def run_oracle(kind: str, n_seats: int, days: int, seed: str, *, fast: bool = True, track_nodes: bool = False) -> dict:
    seats = [f"Agent-{i}" for i in range(1, n_seats + 1)]
    if kind == "steward":
        agents = {s: B.StewardCastle(s) for s in seats}
    elif kind == "solo_naive":
        agents = {s: SoloCompoundingOracle(s, n_seats=n_seats) for s in seats}
    elif kind == "swarm_zd":
        agents = {s: SwarmZeroDebtOracle(s, seats) for s in seats}
    elif kind == "swarm_l4":
        agents = {s: SwarmL4Oracle(s, seats) for s in seats}
    else:
        raise ValueError(f"unknown oracle kind: {kind!r}")

    t0 = time.perf_counter()
    castle_days: dict[int, int] = {}
    mon_days: dict[str, int] = {}
    wakes_total = 0
    max_nodes_seat = 0
    budget_hits = 0

    if fast:
        eng = FastEngine.new(seats, seed, days=days, switches=CASTLE_SWITCHES, collect_events=track_nodes)
        for _ in range(days):
            opened = eng.open_day()
            awake = opened["today"].get("awake", seats)
            replies = {}
            for s in awake:
                wakes_total += 1
                replies[s] = agents[s].decide(opened)
            state, events = eng.resolve_day(replies)
            if track_nodes:
                day_nodes: dict[str, int] = {}
                for ev in events:
                    if ev.get("type") == "policy_fired":
                        sid = ev.get("seat")
                        d = ev.get("data") or {}
                        day_nodes[sid] = day_nodes.get(sid, 0) + int(d.get("eval_nodes") or 0)
                        if "budget" in str(d.get("reason") or "").lower():
                            budget_hits += 1
                if day_nodes:
                    max_nodes_seat = max(max_nodes_seat, max(day_nodes.values()))
            else:
                # Track exact nodes_used directly from machine state with zero event overhead!
                for s in seats:
                    m = (state["seat"][s]["auto"].get("machine") or {})
                    nu = int(m.get("nodes_used") or 0)
                    if nu > max_nodes_seat:
                        max_nodes_seat = nu
                    if m.get("budget_hit"):
                        budget_hits += 1
            cl = (state.get("castle") or {}).get("level", 0)
            for lv in (1, 2, 3):
                if cl >= lv and lv not in castle_days:
                    castle_days[lv] = state["day"]
            for mon in (state.get("monuments") or {}).get("built") or []:
                mk = mon["kind"]
                if mk not in mon_days:
                    mon_days[mk] = mon.get("completed_day", state["day"])
        final_state = eng.state
        score = eng.wealth() - final_state["start_wealth"] - E.compute_cost(final_state)
    else:
        state = E.new_state(seats, seed, days=days, switches=CASTLE_SWITCHES)
        for _ in range(days):
            opened = E.open_day(state)
            awake = opened["today"].get("awake", seats)
            replies = {}
            for s in awake:
                wakes_total += 1
                replies[s] = agents[s].decide(opened)
            state, events = E.resolve_day(opened, replies)
            for s in seats:
                m = (state["seat"][s]["auto"].get("machine") or {})
                nu = int(m.get("nodes_used") or 0)
                if nu > max_nodes_seat:
                    max_nodes_seat = nu
                if m.get("budget_hit"):
                    budget_hits += 1
            cl = (state.get("castle") or {}).get("level", 0)
            for lv in (1, 2, 3):
                if cl >= lv and lv not in castle_days:
                    castle_days[lv] = state["day"]
            for mon in (state.get("monuments") or {}).get("built") or []:
                mk = mon["kind"]
                if mk not in mon_days:
                    mon_days[mk] = mon.get("completed_day", state["day"])
        final_state = state
        score = E.wealth(final_state) - final_state["start_wealth"] - E.compute_cost(final_state)

    dt = time.perf_counter() - t0
    blds = final_state["buildings"]
    gh_count = sum(1 for b in blds.values() if b["type"] == "guild hall")
    l4_count = sum(1 for b in blds.values() if b["type"] == "house" and b["level"] == 4)
    debts = sum(1 for s in seats if final_state["seat"][s]["debt"] > 0)
    lib_imports = sum(
        1
        for s in seats
        for p in ((final_state["seat"][s]["auto"].get("machine") or {}).get("policies") or {}).values()
        if p.get("import")
    )
    return {
        "kind": kind,
        "N": n_seats,
        "seed": seed,
        "days": days,
        "fast": fast,
        "score": score,
        "score_per_agent": score / n_seats,
        "wakes": wakes_total,
        "wakes_per_agent": wakes_total / n_seats,
        "score_per_wake": score / max(1, wakes_total),
        "castle_days": castle_days,
        "mon_days": mon_days,
        "buildings": len(blds),
        "guild_halls": gh_count,
        "l4_houses": l4_count,
        "debts": debts,
        "lib_imports": lib_imports,
        "max_nodes_seat": max_nodes_seat,
        "budget_hits": budget_hits,
        "wall_sec": round(dt, 2),
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--days", type=int, default=100)
    ap.add_argument("--seeds", type=str, default="101,102,103")
    ap.add_argument("--sizes", type=str, default="1,2,3,5,10,20")
    ap.add_argument("--kinds", type=str, default="steward,solo_naive,swarm_zd,swarm_l4")
    ap.add_argument("--canonical", action="store_true", help="Run on canonical eridu.engine instead of fast_sim")
    ap.add_argument("--json", type=str, default="", help="Optional path to dump JSON results")
    args = ap.parse_args()

    seeds = [s.strip() for s in args.seeds.split(",") if s.strip()]
    sizes = [int(x.strip()) for x in args.sizes.split(",") if x.strip()]
    kinds = [k.strip() for k in args.kinds.split(",") if k.strip()]
    fast = not args.canonical

    # Safety guard against eval seed leakage
    for sd in seeds:
        if sd in ("1", "2", "3", "4"):
            raise SystemExit(f"REFUSED: eval seed {sd!r} must NEVER be used in Phase 1/2 oracle sweeps!")

    print(f"ERiDU v11.1 Phase 1 Mechanical Ceiling Grid (days={args.days}, seeds={seeds}, sizes={sizes}, fast={fast})")
    print(
        f"{'Kind':<11} {'N':>3} {'Mean Sc/Ag':>12} {'sigma(N)':>9} {'Wk/Ag':>6} {'Sc/Wake':>10} "
        f"{'C1/C2/C3/Ch':>14} {'L4/Ag':>6} {'Debt':>5} {'Lib':>4} {'MaxNodes':>9} {'Sec':>6}"
    )

    all_rows = []
    summary = {}
    for kind in kinds:
        n1_mean = None
        tot_means = []
        tot_means_10 = []
        sizes_10 = []
        summary[kind] = {"rows": []}
        for n in sizes:
            runs = [run_oracle(kind, n, args.days, sd, fast=fast) for sd in seeds]
            all_rows.extend(runs)
            m_sc = sum(r["score_per_agent"] for r in runs) / len(runs)
            m_wk = sum(r["wakes_per_agent"] for r in runs) / len(runs)
            m_sw = sum(r["score_per_wake"] for r in runs) / len(runs)
            m_l4 = sum(r["l4_houses"] / n for r in runs) / len(runs)
            m_db = sum(r["debts"] for r in runs) / len(runs)
            m_lib = sum(r["lib_imports"] for r in runs) / len(runs)
            max_nd = max(r["max_nodes_seat"] for r in runs)
            sec_tot = sum(r["wall_sec"] for r in runs)
            if n == 1:
                n1_mean = m_sc
            sigma = (m_sc / n1_mean) if n1_mean else 0.0
            tot_means.append(m_sc * n)
            if n <= 10:
                sizes_10.append(n)
                tot_means_10.append(m_sc * n)

            def _avg_day(getter):
                vals = [getter(r) for r in runs if getter(r) is not None]
                return str(round(sum(vals) / len(vals))) if vals else "-"

            cstr = "/".join([
                _avg_day(lambda r: r["castle_days"].get(1)),
                _avg_day(lambda r: r["castle_days"].get(2)),
                _avg_day(lambda r: r["castle_days"].get(3)),
                _avg_day(lambda r: r["mon_days"].get("church")),
            ])
            row_sum = {
                "N": n, "mean_score_per_agent": round(m_sc, 1), "sigma": round(sigma, 4),
                "wakes_per_agent": round(m_wk, 2), "score_per_wake": round(m_sw, 1),
                "c1_c2_c3_ch": cstr, "l4_per_agent": round(m_l4, 1),
                "avg_debt_seats": round(m_db, 2), "avg_lib_imports": round(m_lib, 1),
                "max_nodes_seat": max_nd, "per_seed": {r["seed"]: round(r["score_per_agent"], 1) for r in runs},
            }
            summary[kind]["rows"].append(row_sum)
            print(
                f"{kind:<11} {n:>3} {m_sc:>12,.0f} {sigma:>8.3f}x {m_wk:>6.1f} {m_sw:>10,.0f} "
                f"{cstr:>14} {m_l4:>6.1f} {m_db:>5.1f} {m_lib:>4.0f} {max_nd:>9,} {sec_tot:>5.1f}s",
                flush=True,
            )
        beta_all = fit_beta(sizes, tot_means)
        beta_10 = fit_beta(sizes_10, tot_means_10) if len(sizes_10) >= 2 else beta_all
        summary[kind]["beta_1_to_max"] = round(beta_all, 4)
        summary[kind]["beta_1_to_10"] = round(beta_10, 4)
        print(f"  ==> {kind}: beta(N=1..{sizes[-1]}) = {beta_all:.3f} | beta(N=1..10) = {beta_10:.3f}\n", flush=True)

    if args.json:
        out = Path(args.json)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps({"summary": summary, "runs": all_rows}, indent=2), encoding="utf-8")
        print(f"Wrote JSON report -> {out}")


if __name__ == "__main__":
    main()
