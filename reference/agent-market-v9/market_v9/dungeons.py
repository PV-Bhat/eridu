"""Quote and sample the same solo dungeon distribution."""

from collections import Counter
from dataclasses import dataclass

from ..catalog import MATERIALS, SET_LEVEL, SET_ORDER, SET_PIECES, SLOTS, WEAPON_NAMES


@dataclass(frozen=True)
class Dungeon:
    name: str
    tier: int
    energy: int
    escrow: int
    high: bool


@dataclass(frozen=True)
class Loot:
    item: str
    qty: int
    probability: float


@dataclass(frozen=True)
class Quote:
    dungeon: Dungeon
    win_chance: float
    win_rolls: int
    loss_rolls: int
    win_loot: tuple[Loot, ...]
    loss_loot: tuple[Loot, ...]
    gem_range: tuple[int, int]
    rune: str | None
    rune_chance: float
    wear: tuple[str, ...]
    wear_value: float
    ev: float


def board(base, era):
    row = base.dungeon_board[era]
    return tuple(Dungeon(name, tier, base.dungeon_energy[high], base.dungeon_stakes[tier - 1], high)
                 for i, (name, tier) in enumerate(row) for high in (i == len(row) - 1,))


def _distribution(dungeon, rarity, unit, mult, start):
    atoms = []
    for tier, probability in rarity.items():
        if not probability:
            continue
        family = [(name, abs(SET_LEVEL[item.set_name] - dungeon.tier))
                  for name, item in MATERIALS.items() if item.tier == tier]
        closest = min(distance for _, distance in family)
        weights = [2 if distance == closest else 1 for _, distance in family]
        for (name, _), weight in zip(family, weights):
            qty = max(1, round(unit * mult[tier] / start[name]))
            atoms.append(Loot(name, qty, probability * weight / sum(weights)))
    return tuple(atoms)


def net_value(prices, gems, items, loss, wear):
    return gems + sum(prices[item] * qty for item, qty in items.items()) - loss - wear


def quote(base, dungeon, era, gear, catalog, start, prices, variants, enchanting):
    """Value all gains and used gear at the same pre-entry prices."""
    if not all(slot in gear for slot in SLOTS):
        return None
    names = [piece["item"] for piece in gear.values()]
    level = sum(SET_LEVEL[catalog[gear[slot]["item"]].set_name] for slot in SLOTS) // len(SLOTS)
    weapon = gear.get("Weapon")
    tier = dungeon.tier
    odds = base.dungeon_win
    win = odds["base"] + (level - tier) * odds["over" if level >= tier else "under"]
    if weapon:
        name = weapon["item"]
        win += odds["weapon_at" if SET_LEVEL[catalog[name].set_name] >= tier else "weapon_below"]
        if name in variants:
            win += base.rune_luck[variants[name][1] - 1]
    if dungeon.high:
        win += odds["boss"]
    win = round(min(odds["max"], max(odds["min"], win)), 4)

    rarity = dict(base.dungeon_rarity[(tier - 1) // 2])
    for _ in range(max(0, (level - tier) // 2)):
        c, r, e, l = (rarity[k] for k in "CREL")
        rarity = dict(zip("CREL", (0.0, c, r, e + l)))
    set_name = SET_ORDER[tier - 1]
    kit = (*SET_PIECES[set_name], WEAPON_NAMES[base.weapon_names][set_name])
    carried = sum(start[variants[name][0] if name in variants else name] for name in names)
    box = min(sum(start[name] for name in kit), carried) * base.dungeon_loot_value
    if dungeon.high:
        box *= base.dungeon_boss_loot
    repeats = base.dungeon_rolls[dungeon.high]
    mean = box * base.dungeon_gem_share * repeats / base.dungeon_rolls[0]
    gems = round(mean * 0.5), round(mean * 1.5)
    mult = base.dungeon_roll_mult
    unit = box * (1 - base.dungeon_gem_share) / (base.dungeon_rolls[0] *
                                                sum(p * mult[k] for k, p in rarity.items()))
    loot = _distribution(dungeon, rarity, unit, mult, start)
    consolation = _distribution(dungeon, {"C": 1.0}, unit, mult, start)
    rune = f"Rune T{era + 1}" if enchanting else None
    rune_chance = base.dungeon_rune_drop[dungeon.high] if rune else 0.0
    wear = tuple(piece["item"] for _, piece in sorted(gear.items()) if not piece.get("spent"))
    wear_value = sum(prices[name] for name in wear)

    def mean_loot(atoms):
        return sum(atom.probability * atom.qty * prices[atom.item] for atom in atoms)

    win_value = sum(gems) / 2 + repeats * mean_loot(loot) + (rune_chance * prices[rune] if rune else 0)
    loss_value = base.dungeon_consolation * mean_loot(consolation) - dungeon.escrow
    ev = win * win_value + (1 - win) * loss_value - wear_value
    return Quote(dungeon, win, repeats, base.dungeon_consolation, loot, consolation, gems,
                 rune, rune_chance, wear, wear_value, ev)


def sample(quote, draw):
    win_draw = draw("win", 0)
    won = win_draw < quote.win_chance
    atoms = quote.win_loot if won else quote.loss_loot
    items = Counter()
    for i in range(quote.win_rolls if won else quote.loss_rolls):
        u = draw("win-loot" if won else "loss-loot", i)
        for atom in atoms:
            u -= atom.probability
            if u < 0:
                break
        items[atom.item] += atom.qty
    if not won:
        return win_draw, won, 0, dict(items)
    low, high = quote.gem_range
    gems = low + int(draw("gems", 0) * (high - low + 1))
    if quote.rune and draw("rune", 0) < quote.rune_chance:
        items[quote.rune] += 1
    return win_draw, won, gems, dict(items)
