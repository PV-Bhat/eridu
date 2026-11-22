"""Dungeon EV per matched kit, and enchanting's marginal round value, from the v9 quote function at start prices.

    python v9/dungeon_ev.py

A "round" is the best normal-dungeon round: two entries, with the kit's wear charged on the first entry only.
The enchanted weapon's wear includes its rune, so the marginal value is net of the rune.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from market.catalog import SET_ORDER, SET_PIECES, WEAPON_NAMES, enchanted_name  # noqa: E402
from market.v9 import dungeons  # noqa: E402
from market.v9.economy import BASE, ENCHANT_PRICES, ENCHANTED, START_PRICES, catalog  # noqa: E402

CATALOG = catalog(type("C", (), {"enchanting": True})())
PRICES = START_PRICES | ENCHANT_PRICES


def kit(level, weapon=None):
    s = SET_ORDER[level - 1]
    gear = {slot: {"item": p} for slot, p in zip(("Head", "Body", "Legs"), SET_PIECES[s])}
    gear["Weapon"] = {"item": weapon or WEAPON_NAMES[BASE.weapon_names][s]}
    return gear


def quote(d, era, gear):
    return dungeons.quote(BASE, d, era, gear, CATALOG, PRICES, PRICES, ENCHANTED, True)


def main():
    print("First-entry EV (kit level = dungeon tier, with the matching weapon)")
    for era in range(4):
        for d in dungeons.board(BASE, era):
            q = quote(d, era, kit(d.tier))
            print(f"  era {era + 1} {d.name:<20} T{d.tier}{' high' if d.high else '     '}  win {q.win_chance:.2f}"
                  f"  kit {q.wear_value:6.0f}  first entry {q.ev:7.1f}  second entry {q.ev + q.wear_value:7.1f}")
    print("\nEnchanting with the era's rune: marginal two-entry round value, net of the rune")
    for era in range(4):
        t = era + 1
        for d in dungeons.board(BASE, era):
            if d.high:
                continue
            for level in range(max(1, d.tier - 1), min(8, d.tier + 1) + 1):
                plain = quote(d, era, kit(level))
                w = WEAPON_NAMES[BASE.weapon_names][SET_ORDER[level - 1]]
                magic = quote(d, era, kit(level, enchanted_name(w, t, BASE.rune_luck[t - 1], BASE.enchant_stat)))
                base = 2 * plain.ev + plain.wear_value
                gain = 2 * magic.ev + magic.wear_value - base
                print(f"  era {t} {d.name:<20} T{d.tier} kit L{level}: round {base:7.1f}  enchanted T{t} {gain:+7.1f}"
                      f"  (rune {BASE.rune_price[t - 1]})")


if __name__ == "__main__":
    main()
