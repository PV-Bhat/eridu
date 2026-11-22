"""Scripted v9 policies for calibration. They play through the real round driver (`runner.run`).

A bot reads only the seat's committed view, which is the exact view its wake was rendered from (the backend checks
this), and it returns an ordinary reply. So bots and models share the snapshot-then-apply barrier. A bot keeps its
day of the last offering in its memory note, as a model would.

Policies:
- idle: no actions.
- liquidator: sells all free holdings every round (a strategy that should lose).
- crafter: offerings, target pieces from the forge, mining for recipes, and surplus sales. No dungeons.
- delver: armor, dungeon rounds with a positive quoted total, its own kits, mining and surplus sales.
- generalist: crafter and delver together, plus enchanting when the game has it.
- generalist-noenchant: the generalist without enchanting.
- matched-delver: crafts and wears a matched kit (three armor pieces and the weapon of one set) for the highest
  normal dungeon it can supply, then plays two-entry rounds with a positive quoted total.
- matched-generalist: offerings and target pieces, plus the matched delver.

`noise` is the chance that the bot drops a planned action. The draw is keyed by the full seat name, so the two teams
diverge even with mirrored starts. It stands in for decision noise.
"""

from collections import Counter

from ..catalog import MATERIALS, SET_LEVEL, SET_ORDER, SET_PIECES, SLOTS, WEAPON_NAMES
from . import economy
from .views import render

ARMOR = SLOTS                                  # Head, Body, Legs
RESERVE = 60                                   # gems a bot keeps for fuel
SURPLUS = 12                                   # unneeded material units a bot keeps before it sells


def _level(catalog, item):
    return SET_LEVEL[catalog[item].set_name]


class Plan:
    """A seat's working copy of its own free holdings, energy and forge slots while it builds one reply."""

    def __init__(self, view, catalog, config, noise=0.0):
        self.view, self.catalog, self.config, self.noise = view, catalog, config, noise
        self.seat, self.day = view.header[0], view.header[3]
        self.items = Counter(dict(view.account.free_items))
        self.gems = view.account.free_gems
        self.energy = view.work.energy
        self.slots = view.work.slots
        self.gear = dict(view.account.gear)
        self.recipes = {r[0]: r for r in view.work.recipes}
        self.memory = view.memory
        self.actions = []
        self.planned = 0                       # planned actions, kept or dropped; keys the noise draw
        self.coming = Counter()                # crafted this round, delivered at round close
        self.wanted = Counter()                # pieces the seat plans to make: target pieces, then its next kit

    def add(self, action):
        """Plan an action. With noise, a keyed draw may drop it: then it returns False and nothing follows from it."""
        self.planned += 1
        index = self.planned
        if self.noise and economy.draw(self.config.seed, "bot-noise", self.seat, self.view.header[2], index) < self.noise:
            return False
        self.actions.append(action)
        return True

    def can_craft(self, item):
        recipe = self.recipes.get(item)
        if recipe is None:
            return None
        _, fuel, slots, mats = recipe
        if self.energy < slots or self.slots < slots or self.gems - fuel < RESERVE:
            return None
        if any(self.items[name] < qty for name, qty in mats):
            return None
        return recipe

    def craft(self, item):
        recipe = self.can_craft(item)
        if recipe is None:
            return False
        _, fuel, slots, mats = recipe
        for name, qty in mats:
            self.items[name] -= qty
        self.gems -= fuel
        self.energy -= slots
        self.slots -= slots
        self.coming[item] += 1
        self.add({"kind": "forge", "op": "craft", "item": item, "deliver_to": self.seat})
        return True

    def reserved(self):
        """Pieces the seat keeps for its offering targets."""
        return Counter(p for name, _ in self.view.work.targets for p in SET_PIECES[name])

    def spare(self, slot):
        keep = self.reserved()
        return [n for n, k in self.items.items()
                if k > keep[n] and n in self.catalog and self.catalog[n].slot == slot]


def _redeem(plan):
    if plan.energy < 1 or plan.memory == f"offered on day {plan.day}":
        return
    for name, _ in sorted(plan.view.work.targets, key=lambda t: -t[1]):
        if all(plan.items[p] >= 1 for p in SET_PIECES[name]):
            if plan.add({"kind": "offering", "op": "redeem", "target": name}):
                for p in SET_PIECES[name]:
                    plan.items[p] -= 1
                plan.energy -= 1
                plan.memory = f"offered on day {plan.day}"
            return                              # one set per day


def _target_pieces(plan):
    for name, _ in sorted(plan.view.work.targets, key=lambda t: -t[1]):
        for piece in SET_PIECES[name]:
            if plan.items[piece] + plan.coming[piece] < 1 and piece in plan.recipes:
                plan.wanted[piece] += 1
                plan.craft(piece)


def _round_options(quoted, energy):
    """Each way to spend a round on dungeons, with its quoted total: wear is charged on the first entry only."""
    options = []
    for d, q in quoted:
        if d.high:
            if energy >= d.energy:
                options.append(((d,), round(q.ev, 2)))
            continue
        for d2, q2 in quoted:
            if not d2.high and energy >= d.energy + d2.energy:
                options.append(((d, d2), round(q.ev, 2) + round(q2.ev + q2.wear_value, 2)))
        if energy >= d.energy:
            options.append(((d,), round(q.ev, 2)))
    return options


def _delve(plan):
    """Spend the round on dungeons if the quoted round total is positive, then put on the next kit."""
    quoted = [(d, q) for d, q in plan.view.work.dungeons if q is not None]
    options = [(ev, ds) for ds, ev in _round_options(quoted, plan.energy)
               if ev > 0 and plan.gems - sum(d.escrow for d in ds) >= RESERVE]
    worn = bool(options)
    if options:
        _, entries = max(options, key=lambda pair: (pair[0], tuple(d.name for d in pair[1])))
        for d in entries:
            plan.add({"kind": "dungeon", "op": "enter", "dungeon": d.name})
            plan.energy -= d.energy
            plan.gems -= d.escrow               # the escrow returns on a win; plan for a loss
    for slot in (*ARMOR, "Weapon"):
        if slot in plan.gear and not worn:
            continue
        best = max(plan.spare(slot), key=lambda n: (n in economy.ENCHANTED, _level(plan.catalog, n), n), default=None)
        if best:
            plan.items[best] -= 1
            plan.add({"kind": "gear", "op": "equip", "item": best})
            plan.gear[slot] = best


def _next_kit(plan):
    """One piece for each armor slot with no spare, at the highest level up to one above the era."""
    era_top = plan.view.work.era + 1
    for slot in ARMOR:
        if plan.spare(slot) or any(plan.catalog[n].slot == slot for n in plan.coming):
            continue
        options = [n for n in plan.recipes if n in plan.catalog and plan.catalog[n].slot == slot
                   and _level(plan.catalog, n) <= era_top]
        if not options:
            continue
        makeable = [n for n in options if plan.can_craft(n)]
        if makeable:
            plan.craft(max(makeable, key=lambda n: (_level(plan.catalog, n), n)))
        else:
            plan.wanted[max(options, key=lambda n: (_level(plan.catalog, n), n))] += 1


def _enchant(plan):
    runes = sorted((n for n, k in plan.items.items() if k > 0 and n.startswith("Rune T")), reverse=True)
    weapons = sorted((n for n, k in plan.items.items() if k > 0 and n in economy.WEAPON_IDS),
                     key=lambda n: (-_level(plan.catalog, n), n))
    if runes and weapons and plan.energy >= 1 and plan.slots >= 1:
        plan.items[runes[0]] -= 1
        plan.items[weapons[0]] -= 1
        plan.energy -= 1
        plan.slots -= 1
        plan.add({"kind": "forge", "op": "enchant", "item": weapons[0], "rune": runes[0], "deliver_to": plan.seat})


def _shortfall(plan):
    need = Counter()
    for piece, n in plan.wanted.items():
        for name, qty in plan.recipes[piece][3]:
            need[name] += qty * n
    return Counter({name: qty - plan.items[name] for name, qty in need.items() if qty > plan.items[name]})


def _mine(plan):
    """Mine the material the planned pieces lack most, else the lot with the best buyback per energy."""
    mines = {item: (energy, qty) for item, energy, qty in plan.view.work.mines if energy == 1}
    short = [(n, item) for item, n in _shortfall(plan).items() if item in mines]
    if short:
        item = max(short)[1]
    else:
        prices = dict(plan.view.market.quotes)
        choices = [(qty * prices.get(item, 0), item) for item, (_, qty) in mines.items()
                   if plan.items[item] < SURPLUS]
        if not choices:
            return
        item = max(choices)[1]
    energy, _ = mines[item]
    lots = min(plan.energy // energy, plan.slots)
    if lots >= 1:
        plan.energy -= lots * energy
        plan.slots -= lots
        plan.add({"kind": "forge", "op": "mine", "item": item, "qty": lots, "deliver_to": plan.seat})


def _sell_surplus(plan):
    need = _shortfall(plan) + Counter({name: qty for piece, n in plan.wanted.items()
                                      for name, qty in plan.recipes[piece][3]})
    for name, qty in sorted(plan.items.items()):
        extra = qty - max(SURPLUS, need[name])
        if name in MATERIALS and extra > 0:
            plan.items[name] -= extra
            plan.add({"kind": "shop", "op": "sell", "item": name, "qty": extra})


def _liquidate(plan):
    for name, qty in sorted(plan.items.items()):
        if qty > 0:
            plan.add({"kind": "shop", "op": "sell", "item": name, "qty": qty if name in MATERIALS else 1})


def _fuzz(plan, config):
    """Random actions over every operation, many of them invalid. Not a strategy: it drives conservation tests."""
    view, seat, rnd = plan.view, plan.seat, plan.view.header[2]
    seats = config.seats()
    mates = [s for s in config.members(config.team_of(seat)) if s != seat]
    u = iter(economy.draw(config.seed, "fuzz", seat, rnd, i) for i in range(10_000))

    def pick(options):
        options = list(options)
        return options[int(next(u) * len(options))] if options else None

    held = [n for n, k in plan.items.items() if k > 0]
    cat = list(plan.catalog)

    def bundle():
        item = pick(held) if next(u) < 0.7 else pick(cat)
        items = {item: 1 + int(next(u) * 3)} if item and next(u) < 0.6 else {}
        return {"gems": int(next(u) * 80) if not items or next(u) < 0.3 else 0, "items": items}

    makers = {
        "buy": lambda: {"kind": "shop", "op": "buy",
                        "listing_id": pick([lid for lid, *_ in view.market.listings] or [1]) + (next(u) < 0.1)},
        "sell": lambda: {"kind": "shop", "op": "sell", "item": pick(held or cat), "qty": 1 + int(next(u) * 3)},
        "sell_gear": lambda: {"kind": "shop", "op": "sell_gear", "slot": pick((*ARMOR, "Weapon"))},
        "give": lambda: {"kind": "trade", "op": "give", "to": pick(seats), "give": bundle()},
        "propose": lambda: {"kind": "trade", "op": "propose", "to": pick(seats), "give": bundle(), "get": bundle(),
                            "note": None, **({"order": {"item": pick(cat), "qty": 1 + int(next(u) * 2),
                                                        "due_day": view.header[3] + int(next(u) * 3)}}
                                             if next(u) < 0.3 else {})},
        "respond": lambda: {"kind": "trade", "op": pick(("accept", "accept", "reject", "cancel")),
                            "offer_id": pick([o.offer_id for o in view.offers] or [1])},
        "request": lambda: {"kind": "request", "op": "post", "item": pick(held or cat), "qty": 1 + int(next(u) * 3),
                            "due_round": rnd + int(next(u) * 6), "fulfiller": pick([None, *mates, *seats])},
        "fulfil": lambda: next(({"kind": "request", "op": "fulfil", "request_id": r.request_id, "to": r.owner,
                                 "qty": 1 + int(next(u) * remaining)}
                                for r, remaining in [pick(view.requests)] if r), None) if view.requests else None,
        "equip": lambda: {"kind": "gear", "op": "equip",
                          "item": pick([n for n in held if plan.catalog.get(n) and plan.catalog[n].slot] or cat)},
        "unequip": lambda: {"kind": "gear", "op": "unequip", "slot": pick((*ARMOR, "Weapon"))},
        "enter": lambda: {"kind": "dungeon", "op": "enter", "dungeon": pick(d.name for d, _ in view.work.dungeons)},
        "craft": lambda: {"kind": "forge", "op": "craft", "item": pick(plan.recipes), "deliver_to": pick([seat, *mates])},
        "mine": lambda: {"kind": "forge", "op": "mine", "item": pick(i for i, _, _ in view.work.mines),
                         "qty": 1 + int(next(u) * 3), "deliver_to": pick([seat, *mates])},
        "enchant": lambda: {"kind": "forge", "op": "enchant", "item": pick(economy.WEAPON_IDS),
                            "rune": pick(("Rune T1", "Rune T2", "Rune T3", "Rune T4")), "deliver_to": seat},
        "redeem": lambda: {"kind": "offering", "op": "redeem",
                           "target": pick([t for t, _ in view.work.targets
                                           if all(plan.items[p] for p in SET_PIECES[t])]
                                          or [t for t, _ in view.work.targets] or list(SET_PIECES))},
        "craft_target": lambda: {"kind": "forge", "op": "craft", "deliver_to": seat,
                                 "item": pick([p for t, _ in view.work.targets for p in SET_PIECES[t]
                                               if p in plan.recipes] or list(plan.recipes))},
        "message": lambda: {"kind": "message", "op": "send", "text": f"fuzz {rnd}",
                            "to": "team" if next(u) < 0.3 else [pick(seats) for _ in range(1 + int(next(u) * 3))],
                            "reply_to": pick([None, None, *(m.msg_id for m in view.inbox or ()), 10_000])},
        "post": lambda: {"kind": "board", "op": "post", "type": pick(("need", "offer", "plan", "note")),
                         "text": f"fuzz {rnd}"},
        "delete": lambda: {"kind": "board", "op": "delete",
                           "post_id": pick([p.post_id for p in view.board or () if p.author == seat] or [1])},
        "status": lambda: {"kind": "status", "op": "set", "scope": pick(("team", "global")), "text": f"fuzz {rnd}"},
    }
    if not config.enchanting:
        del makers["enchant"]
    if config.arm != "open":
        del makers["message"]
    if config.arm == "silent":
        del makers["post"], makers["delete"], makers["status"]
    def kit_and_enter():
        """Equip a held piece in every armor slot, then enter: the path that spends and retires gear."""
        for slot in ARMOR:
            piece = pick(n for n in held if plan.catalog.get(n) and plan.catalog[n].slot == slot)
            if piece:
                plan.add({"kind": "gear", "op": "equip", "item": piece})
        return makers["enter"]()

    makers["kit_and_enter"] = kit_and_enter
    names = sorted(makers)
    for _ in range(3 + int(next(u) * 6)):
        action = makers[pick(names)]()
        if action:
            plan.add(action)


MINEABLE = {item for item, (energy, _) in economy.mine_options().items() if energy == 1}


def _matched_set(plan):
    """The highest normal-dungeon tier on the board whose kit the seat can make from held or mineable materials."""
    weapons = WEAPON_NAMES[economy.BASE.weapon_names]
    for tier in sorted({d.tier for d, _ in plan.view.work.dungeons if not d.high}, reverse=True):
        name = SET_ORDER[tier - 1]
        kit = (*SET_PIECES[name], weapons[name])
        if all(k in plan.recipes for k in kit) and all(
                m in MINEABLE or plan.items[m] >= q for k in kit for m, q in plan.recipes[k][3]):
            return kit
    return None


def _matched_delve(plan):
    """Enter on a positive quoted round, then wear and craft the matched kit for the next one."""
    quoted = [(d, q) for d, q in plan.view.work.dungeons if q is not None]
    options = [(ev, ds) for ds, ev in _round_options(quoted, plan.energy)
               if ev > 0 and plan.gems - sum(d.escrow for d in ds) >= RESERVE]
    worn = bool(options)
    if options:
        _, entries = max(options, key=lambda pair: (pair[0], tuple(d.name for d in pair[1])))
        for d in entries:
            if plan.add({"kind": "dungeon", "op": "enter", "dungeon": d.name}):
                plan.energy -= d.energy
                plan.gems -= d.escrow
    kit = _matched_set(plan)
    if kit is None:
        return
    for item in kit:
        slot = plan.catalog[item].slot
        if plan.gear.get(slot) == item and not worn:
            continue
        if plan.items[item] > 0 and plan.add({"kind": "gear", "op": "equip", "item": item}):
            plan.items[item] -= 1
            plan.gear[slot] = item
    for item in kit:
        if plan.items[item] + plan.coming[item] < 1:
            plan.wanted[item] += 1
            plan.craft(item)


STEPS = {"redeem": _redeem, "matched_delve": _matched_delve, "delve": _delve, "enchant": _enchant, "targets": _target_pieces, "kit": _next_kit,
         "mine": _mine, "sell": _sell_surplus, "liquidate": _liquidate}
POLICIES = {
    "idle": (),
    "liquidator": ("liquidate",),
    "crafter": ("redeem", "targets", "mine", "sell"),
    "delver": ("delve", "kit", "mine", "sell"),
    "generalist": ("redeem", "enchant", "delve", "targets", "kit", "mine", "sell"),
    "generalist-noenchant": ("redeem", "delve", "targets", "kit", "mine", "sell"),
    "fuzz": ("fuzz",),
    "matched-delver": ("matched_delve", "mine", "sell"),
    "matched-generalist": ("redeem", "targets", "matched_delve", "mine", "sell"),
}


def decide(policy, view, config, noise=0.0):
    """The reply for one wake: an actions list and, when it changed, the memory note."""
    plan = Plan(view, economy.catalog(config), config, noise)
    for step in POLICIES[policy]:
        if step == "fuzz":
            _fuzz(plan, config)
        elif step != "enchant" or config.enchanting:
            STEPS[step](plan)
    reply = {"actions": plan.actions, "action_summary": f"bot {policy}"}
    if plan.memory != view.memory:
        reply["memory"] = plan.memory
    return reply


class BotBackend:
    """A mock backend: `policies` maps each seat to a policy name. `transport.send` calls it like any backend."""

    def __init__(self, engine, policies, noise=0.0):
        self.engine, self.policies, self.noise = engine, dict(policies), noise

    def __call__(self, system, prompt, keys=None):
        seat = system.split("\n", 1)[0].removeprefix("You are ").rsplit(" on ", 1)[0]
        view = self.engine.committed_view(seat)
        if render(view)[0] != prompt:
            raise RuntimeError(f"the bot view for {seat} is not the view its wake was rendered from")
        return decide(self.policies[seat], view, self.engine.config, self.noise), {}
