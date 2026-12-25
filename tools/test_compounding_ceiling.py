"""Clean Astra-grade Solo Compounding Oracle testbed (built incrementally from the zero-crash 145k baseline).

Usage:
    python tools/test_compounding_ceiling.py
"""

from __future__ import annotations

import sys
import time
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from eridu import engine as E
from eridu import rules as R
from tools.run_game import PRESETS

CASTLE_SWITCHES = dict(PRESETS["castle"])


def make_solo_compounding_policies() -> list[dict]:
    """Single-wake (Day 1) Astra-grade L4-house + L3-industry compounding machine."""
    policies: list[dict] = []

    # 1. Proven zero-crash dynamic priority (Castle L1/L2/L3 = Day 21/23/25!)
    policies.append({
        "name": "p01_prio",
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
    })

    # 2. Castle L1/L2/L3 delivery
    goods6 = ["timber", "bread", "cloth", "bricks", "furniture", "coin"]
    g6_expr = goods6[-1]
    for idx in range(4, -1, -1):
        g6_expr = ["if", ["==", ["var", "i"], idx], goods6[idx], g6_expr]

    policies.append({
        "name": "p02_castle",
        "when": ["and", ["<", ["castle_level"], 3], [">=", ["count_ge", "joinery", 1], 1], [">=", ["workers"], 12]],
        "do": [
            ["for", "i", ["range", 6], [
                ["let", "g", g6_expr],
                ["let", "need", ["castle_needs", ["var", "g"]]],
                ["if", ["and", [">", ["actions_left"], 0], [">", ["var", "need"], 0]], [
                    ["let", "keep",
                     ["if", ["or", ["==", ["var", "g"], "coin"], ["==", ["var", "g"], "timber"], ["==", ["var", "g"], "bricks"]], 0,
                      ["if", ["==", ["var", "g"], "bread"], ["+", 2, ["house_need", "bread"]],
                       ["house_need", ["var", "g"]]]]],
                    ["let", "avail",
                     ["if", ["==", ["var", "g"], "coin"], ["-", ["cash"], ["var", "keep"]],
                      ["-", ["stock", ["var", "g"]], ["var", "keep"]]]],
                    ["if", [">", ["var", "avail"], 0], [
                        ["try", [["deliver", "castle", ["var", "g"], ["min", ["var", "avail"], ["var", "need"]]]]]
                    ]]
                ]]
            ]]
        ],
    })

    # 3. Phase 1 bootstrap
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
    policies.append({
        "name": "p03_bootstrap",
        "when": ["<", ["castle_level"], 1],
        "do": boot_body,
    })

    # 4. Winery boot as soon as Castle L2 unlocks
    policies.append({
        "name": "p04_winery_boot",
        "when": ["and", [">=", ["castle_level"], 2], ["<", ["count_ge", "winery", 1], 1]],
        "do": [["if", ["and", [">", ["actions_left"], 0], ["can_afford", "winery", 1]], [["build", "winery"]]]],
    })

    # 5. Monuments: Church + Town Hall
    def mon_pol(kind: str, gate, needs_wine: bool, name: str):
        gs = ["timber", "bread", "cloth", "bricks", "furniture", "wine", "coin"] if needs_wine else goods6
        ex = gs[-1]
        for idx in range(len(gs) - 2, -1, -1):
            ex = ["if", ["==", ["var", "i"], idx], gs[idx], ex]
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
                        ["if", [">", ["var", "avail"], 0], [
                            ["try", [["deliver", kind, ["var", "g"], ["min", ["var", "avail"], ["var", "need"]]]]]
                        ]]
                    ]]
                ]]
            ],
        }

    policies.append(mon_pol("church", [">=", ["castle_level"], 3], True, "p05_mon_church"))
    policies.append(mon_pol("town hall", ["and", [">=", ["castle_level"], 3], ["monument", "church"]], False, "p06_mon_th"))

    # 6. Cashflow BEFORE exponential spending
    policies.append({
        "name": "p07b_cash",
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
    })

    # 7. PHASE 2 EXPONENTIAL COMPOUNDING ENGINE (exact 145k baseline + l3_room fix!)
    def upgrade_bt(bt: str, cap: int = 8000):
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

    def build_to(bt: str, tgt_expr, cap: int = 8000):
        return [
            ["let", "diff", ["-", tgt_expr, ["count_ge", bt, 1]]],
            ["if", [">", ["var", "diff"], 0], [
                ["for", "k", ["range", ["min", cap, ["var", "diff"]]], [
                    ["if", ["and", [">", ["actions_left"], 0], ["can_afford", bt, 1]],
                     [["build", bt]], [["break"]]]
                ]]
            ]],
        ]

    policies.append({
        "name": "p08_exponential",
        "when": [">=", ["castle_level"], 1],
        "do": [
            ["let", "c_res", ["if", ["or", ["<", ["castle_level"], 3], ["not", ["monument", "church"]]], 15, 0]],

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
            *upgrade_bt("kiln", 8000),
            *upgrade_bt("clay pit", 8000),
            *upgrade_bt("woodlot", 8000),
            *upgrade_bt("guild hall", 8000),
            *upgrade_bt("winery", 4000),
            *upgrade_bt("joinery", 4000),
            *upgrade_bt("weavery", 4000),
            *upgrade_bt("bakery", 4000),
            *upgrade_bt("flax field", 4000),
            *upgrade_bt("farm", 4000),

            # B. Upgrade ALL existing Houses L3->L4, L2->L3, L1->L2 STRICTLY within permanent daily capacity!
            ["let", "win_cap", ["+", ["*", 4, ["count", "winery", 1]], ["*", 12, ["count", "winery", 2]], ["*", 24, ["count", "winery", 3]]]],
            ["let", "j_cap0", ["+", ["*", 4, ["count", "joinery", 1]], ["*", 12, ["count", "joinery", 2]], ["*", 24, ["count", "joinery", 3]]]],
            ["let", "bk_cap0", ["+", ["*", 4, ["count", "bakery", 1]], ["*", 12, ["count", "bakery", 2]], ["*", 24, ["count", "bakery", 3]]]],

            ["if", ["and", ["monument", "church"], [">", ["count", "house", 3], 0]], [
                ["let", "l4_room", ["-", ["var", "win_cap"], ["house_need", "wine"]]],
                ["if", [">", ["var", "l4_room"], 0], [
                    ["for", "k", ["range", ["min", 8000, ["min", ["count", "house", 3], ["var", "l4_room"]]]], [
                        ["if", ["and", [">", ["actions_left"], 0], ["can_afford", "house", 4],
                                [">=", ["stock", "wine"], ["+", 1, ["house_need", "wine"]]]],
                         [["upgrade", "house L3"]], [["break"]]]
                    ]]
                ]]
            ]],
            ["if", ["and", ["monument", "church"], [">", ["count", "house", 2], 0]], [
                ["let", "l3_room", ["min", ["-", ["var", "j_cap0"], ["+", ["house_need", "furniture"], ["house_need", "wine"]]],
                                    ["-", ["var", "bk_cap0"], ["house_need", "bread"]]]],
                ["if", [">", ["var", "l3_room"], 0], [
                    ["for", "k", ["range", ["min", 8000, ["min", ["count", "house", 2], ["var", "l3_room"]]]], [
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
                    ["for", "k", ["range", ["min", 8000, ["min", ["count", "house", 1], ["var", "l2_room"]]]], [
                        ["if", ["and", [">", ["actions_left"], 0], ["can_afford", "house", 2],
                                [">=", ["stock", "cloth"], ["+", 1, ["house_need", "cloth"]]]],
                         [["upgrade", "house L1"]], [["break"]]]
                    ]]
                ]]
            ]],

            # C. Consumer chains (exact 145k ratios!)
            ["let", "H", ["max", 1, ["//", ["workers"], 14]]],
            ["let", "H_all", ["count_ge", "house", 1]],
            ["let", "bak_need", ["+", 16, ["max", ["house_need", "bread"], ["if", ["monument", "church"], ["*", 2, ["var", "H_all"]], ["var", "H_all"]]]]],
            ["let", "bak_pot", ["+", ["*", 4, ["count", "bakery", 1]], ["*", 12, ["count", "bakery", 2]], ["*", 24, ["+", ["count", "bakery", 3], ["pending", "bakery"]]]]],
            ["if", ["and", ["<", ["var", "bak_pot"], ["var", "bak_need"]], ["<=", ["+", ["count", "bakery", 1], ["count", "bakery", 2]], 8]], [
                *build_to("bakery", ["+", ["count_ge", "bakery", 1], ["clamp", ["//", ["+", ["-", ["var", "bak_need"], ["var", "bak_pot"]], 19], 20], 1, 2000]], 2000),
            ]],
            *build_to("farm", ["+", ["count_ge", "bakery", 1], ["count_ge", "winery", 1]], 4000),
            *build_to("weavery", ["+", 1, ["//", ["+", ["var", "H_all"], 12], 20]], 4000),
            *build_to("flax field", ["count_ge", "weavery", 1], 4000),
            ["if", [">=", ["castle_level"], 2], [
                *build_to("winery", ["if", ["monument", "church"], ["+", 1, ["//", ["+", ["var", "H_all"], 12], 20]], 1], 4000),
            ]],
            ["let", "w_cap", ["+", ["*", 4, ["count", "woodlot", 1]], ["*", 12, ["count", "woodlot", 2]], ["*", 24, ["count", "woodlot", 3]]]],
            ["let", "j_cap", ["+", ["*", 4, ["count", "joinery", 1]], ["*", 12, ["count", "joinery", 2]], ["*", 24, ["count", "joinery", 3]]]],
            ["if", ["<", ["var", "j_cap"], ["//", ["var", "w_cap"], 2]], [
                *build_to("joinery", ["if", ["monument", "church"], ["min", ["max", 1, ["//", ["count_ge", "woodlot", 1], 2]], ["+", 1, ["//", ["+", ["*", 2, ["var", "H_all"]], 12], 20]]], 1], 4000),
            ]],

            # D. Guild Halls + Construction Base (exact 145k ratios!)
            *build_to("guild hall", ["max", 1, ["//", ["+", ["*", 4, ["var", "H"]], 8], 10]], 8000),
            *build_to("kiln", ["count_ge", "clay pit", 1], 8000),
            ["let", "wl_tgt", ["+", ["count_ge", "joinery", 1], ["max", 2, ["//", ["+", ["*", 4, ["var", "H"]], 8], 10]]]],
            ["let", "cp_tgt", ["max", 1, ["//", ["+", ["*", 5, ["var", "H"]], 8], 10]]],
            ["if", ["<", ["building_slots"], ["+", ["workers"], ["max", 24, ["//", ["workers"], 4]]]], [
                ["if", ["<", ["stock", "bricks"], ["*", 2, ["stock", "timber"]]], [
                    *build_to("clay pit", ["var", "cp_tgt"], 8000),
                    *build_to("kiln", ["count_ge", "clay pit", 1], 8000),
                    *build_to("woodlot", ["var", "wl_tgt"], 8000),
                ], [
                    *build_to("woodlot", ["var", "wl_tgt"], 8000),
                    *build_to("clay pit", ["var", "cp_tgt"], 8000),
                    *build_to("kiln", ["count_ge", "clay pit", 1], 8000),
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
                ["let", "h_step", ["clamp", ["min", ["-", ["var", "h_bklg"], ["var", "h_unupg"]], ["//", ["+", ["var", "w_gap"], 5], 6]], 1, 8000]],
                ["for", "k", ["range", ["var", "h_step"]], [
                    ["if", ["and", [">", ["actions_left"], 0], ["can_afford", "house", 1]],
                     [["build", "house"]], [["break"]]]
                ]]
            ]],
        ],
    })

    return policies


def main():
    seats = ["Agent-1"]
    st = E.new_state(seats, days=100, seed="101", switches=CASTLE_SWITCHES)
    pols = make_solo_compounding_policies()
    t0 = time.perf_counter()
    c_days = {}
    max_nodes = 0
    for d in range(1, 101):
        op = E.open_day(st)
        reps = {}
        if d == 1:
            reps["Agent-1"] = {
                "actions": [["build", "woodlot"], ["build", "clay pit"], ["build", "kiln"]],
                "settings": {"wake_policy": None, "machine": {"policies": {"set": pols}}},
                "sleep": {"until": "wake_policy"},
            }
        elif op["seat"]["Agent-1"]["auto"].get("awake", True):
            reps["Agent-1"] = {"sleep": {"until": "wake_policy"}}
        st, evs = E.resolve_day(op, reps)
        for e in evs:
            if e.get("type") == "policy_fired":
                max_nodes = max(max_nodes, int(e["data"].get("eval_nodes") or 0))
        cl = st["castle"]["level"]
        for lv in (1, 2, 3):
            if cl >= lv and lv not in c_days:
                c_days[lv] = d
        if d in (10, 20, 30, 40, 50, 60, 70, 80, 90, 100):
            a1 = st["seat"]["Agent-1"]
            sc = E.wealth(st) - st["start_wealth"]
            gh = sum(1 for b in st["buildings"].values() if b["type"] == "guild hall")
            l4 = sum(1 for b in st["buildings"].values() if b["type"] == "house" and b["level"] == 4)
            mons = [m["kind"] for m in (st.get("monuments") or {}).get("built") or []]
            tmb = a1["stock"].get("timber", 0)
            brk = a1["stock"].get("bricks", 0)
            slots = sum(R.SLOTS[b["level"]] for b in st["buildings"].values() if b["type"] != "house")
            print(f"Day {d:3d}: score={sc:>11,} cl={cl} w={a1['workers']:>6}/{slots:<6} coin={a1['coin']:>8} blds={len(st['buildings']):>5} gh={gh:>4} l4={l4:>4} tmb={tmb:>6} brk={brk:>6} mons={mons}", flush=True)
    c = Counter((b["type"], b["level"]) for b in st["buildings"].values())
    print(f"Castle days: {c_days} | Max AST nodes/policy: {max_nodes:,} | Elapsed: {time.perf_counter()-t0:.2f}s")
    print("Top buildings:", c.most_common(12))


if __name__ == "__main__":
    main()
