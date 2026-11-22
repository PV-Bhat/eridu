"""The v9 shop, transfers and valuation, applied to one round's working copy."""

import hashlib
import json
import math
from collections import Counter
from dataclasses import asdict, dataclass, replace
from types import SimpleNamespace

from ..catalog import ITEMS, MATERIALS, RECIPES, RUNES, SET_LEVEL, SET_PIECES, WEAPONS, WEAPON_NAMES, enchanted_name
from ..config import Config
from . import dungeons
from .outcomes import (Assets, DungeonResolved, FinalScore, GearChanged, GearRetired, GiftSent, JobDelivered,
                       JobQueued, ListingRefusal, MarketOpened, OfferClosed, OfferOpened, OfferingMade,
                       OrderChanged, OrderTerm, Refusal, RequestChanged, RequestOpened, RoundClosed,
                       ShopBought, ShopSold)

# Reuse the published starting tables and shop rates from the legacy preset.
def _base_tables():
    source = Config.v81()
    fields = (
        "weapon_names", "material_price", "weapon_price", "base_price", "slot_price_factor", "vault_seed",
        "material_units", "weapon_units", "unit_overrides", "spec_units", "units_per_tier", "start_gems",
        "min_price", "buyback_pct", "material_floor", "material_unit_impact", "liquidation_material_drop",
        "liquidation_item_drop", "unsold_lot_discount", "eras", "material_lots", "material_lot_size",
        "legendary_lot_eras", "legendary_lot_qty", "legendary_lot_markup", "shop_price_impact",
        "offer_ttl_rounds", "trade_pull_ignore", "trade_pull_clamp", "trade_pull", "trade_pull_tick_cap",
        "volatility", "item_drift", "valuation_window", "quest_energy_role", "forge_slots", "forge_slot_cost",
        "forge_fuel", "mine_yield", "deep_mine_slots", "deep_mine_every", "offering_energy", "redeems_per_tick",
        "era_targets", "era_target_levels", "collector_bounty", "bounty_value_share", "bounty_level_mult",
        "order_max_qty", "dungeon_board", "dungeon_energy", "dungeon_stakes", "dungeon_win", "dungeon_rolls",
        "dungeon_rarity", "dungeon_roll_mult", "dungeon_loot_value", "dungeon_boss_loot", "dungeon_gem_share",
        "dungeon_consolation", "dungeon_rune_drop", "rune_luck", "rune_price", "enchant_stat",
    )
    return SimpleNamespace(**{name: getattr(source, name) for name in fields})


BASE = _base_tables()
CATALOG = {**ITEMS, **MATERIALS, **{n: WEAPONS[n] for n in WEAPON_NAMES[BASE.weapon_names].values()}}
START_PRICES = {n: float(BASE.material_price.get(n, BASE.weapon_price.get(
    n, BASE.base_price[item.tier] * BASE.slot_price_factor.get(item.slot, 1))))
    for n, item in CATALOG.items()}


WEAPON_IDS = tuple(WEAPON_NAMES[BASE.weapon_names].values())
CRAFTABLES = tuple(n for n in CATALOG if n in RECIPES)
ENCHANTED = {enchanted_name(weapon, tier, luck, BASE.enchant_stat): (weapon, tier)
             for weapon in WEAPON_IDS for tier, luck in enumerate(BASE.rune_luck, 1)}
ENCHANT_ITEMS = {**RUNES, **{name: replace(CATALOG[weapon], name=name)
                            for name, (weapon, _) in ENCHANTED.items()}}
ENCHANT_PRICES = {**{name: float(price) for name, price in zip(RUNES, BASE.rune_price)},
                  **{name: START_PRICES[weapon] + BASE.rune_price[tier - 1]
                     for name, (weapon, tier) in ENCHANTED.items()}}


def catalog(config):
    return CATALOG | ENCHANT_ITEMS if config.enchanting else CATALOG


def mine_options():
    return {name: (1, BASE.mine_yield[item.tier]) if item.tier in BASE.mine_yield else (BASE.deep_mine_slots, 1)
            for name, item in MATERIALS.items() if item.tier in BASE.mine_yield or item.tier == "L"}

def table_fingerprint():
    tables = (vars(BASE), [asdict(item) for item in (CATALOG | ENCHANT_ITEMS).values()],
              START_PRICES, ENCHANT_PRICES, ENCHANTED, {n: RECIPES[n] for n in CRAFTABLES}, SET_PIECES)
    encoded = json.dumps(tables, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()
    return hashlib.sha256(encoded).hexdigest()


@dataclass(frozen=True)
class TradeIntent:
    to: str
    give: Assets
    get: Assets
    note: str | None = None
    order: OrderTerm | None = None


def draw(seed, purpose, *key):
    """A keyed uniform variate. Its key layout is part of the v9 economy format."""
    data = json.dumps([1, seed, purpose, *key], separators=(",", ":")).encode()
    return (int.from_bytes(hashlib.sha256(data).digest()[:8], "big") >> 11) / (1 << 53)


def scoped_id(counters, slot, stride):
    """Each visible group has its own sequence and a disjoint set of IDs."""
    key = str(slot)
    ordinal = counters.get(key, 0)
    counters[key] = ordinal + 1
    return ordinal * stride + slot + 1


def party_id(counters, seats, sender, recipients):
    others = tuple(seat for seat in seats if seat != sender)
    width = (1 << len(others)) - 1
    audience = sum(1 << others.index(seat) for seat in recipients)
    return scoped_id(counters, seats.index(sender) * width + audience - 1, len(seats) * width)


def initial_state(config):
    width = max(len(seats) for _, seats in config.roster)
    holdings = [Counter() for _ in range(width)]
    value = [0.0] * width
    vault = Counter(BASE.vault_seed)
    supply = {}
    for name, item in CATALOG.items():
        if item.material:
            qty = BASE.material_units.get(name, 0)
        elif item.slot == "Weapon":
            qty = BASE.weapon_units.get(name, 0)
        else:
            qty = BASE.unit_overrides.get(name, BASE.spec_units if item.spec else BASE.units_per_tier[item.tier])
        supply[name], leftover = divmod(qty, len(config.roster))
        vault[name] += leftover
    for name in sorted(supply, key=lambda n: (-START_PRICES[n], draw(config.seed, "deal-item", n))):
        for unit in range(supply[name]):
            slot = min(range(width), key=lambda i: (value[i], draw(config.seed, "deal-seat", name, unit, i)))
            holdings[slot][name] += 1
            value[slot] += START_PRICES[name]
    prices = START_PRICES | ENCHANT_PRICES if config.enchanting else dict(START_PRICES)
    return {
        "accounts": {seat: {"gems": BASE.start_gems[0], "items": dict(holdings[i]), "gear": {}}
                     for _, seats in config.roster for i, seat in enumerate(seats)},
        "prices": prices, "day_open": dict(prices), "closes": [], "vault": dict(vault),
        "listings": {}, "next_listing": 1, "offers": {}, "next_offer": {}, "receipts": {}, "final_score": None,
        "era": -1, "orders": {}, "requests": {}, "next_request": dict.fromkeys((team for team, _ in config.roster), 1), "digest": {},
    }


def floor(item):
    return min(BASE.min_price, 0.2 * (START_PRICES[item] if item in START_PRICES else ENCHANT_PRICES[item]))


def lot_price(prices, listing):
    each = max(1, round(max(floor(listing["item"]), prices[listing["item"]])))
    return round(each * listing["qty"] * listing["markup"])


def buyback(item, qty, price):
    if item not in MATERIALS:
        return max(1, round(price * BASE.buyback_pct))
    return sum(max(BASE.material_floor, round(price * BASE.buyback_pct * (1 - BASE.material_unit_impact) ** j))
               for j in range(qty))

def liquidation(item, qty, price):
    material = item in MATERIALS
    drop = BASE.liquidation_material_drop if material else BASE.liquidation_item_drop
    minimum = BASE.material_floor if material else 1
    return sum(max(minimum, round(price * BASE.buyback_pct * (1 - drop) ** j)) for j in range(qty))


def _weighted(u, weights):
    threshold = u * sum(weights.values())
    for name, weight in weights.items():
        threshold -= weight
        if threshold < 0:
            return name
    return next(reversed(weights))


def _assets_nonempty(assets):
    return assets.gems > 0 or bool(assets.items)


def shop_multiplier(name, qty, *, buying):
    direction = 1 if buying else -1
    if name in MATERIALS:
        return (1 + direction * BASE.material_unit_impact) ** qty
    return 1 + direction * BASE.shop_price_impact


def offering_bounty(target):
    base_value = sum(START_PRICES[item] for item in SET_PIECES[target])
    return round((BASE.collector_bounty + BASE.bounty_value_share * base_value) *
                 (1 + BASE.bounty_level_mult * SET_LEVEL[target]))


def advance_prices(config, day, prices):
    items = catalog(config)
    seed = config.seed
    for name, price in prices.items():
        if name in ENCHANTED:
            continue
        tier = items[name].tier
        sigma = BASE.volatility["semi" if tier in ("E", "L") else "stable"][1]
        u = draw(seed, "price-shock", day, name, 0)
        v = draw(seed, "price-shock", day, name, 1)
        gaussian = math.sqrt(-2 * math.log1p(-u)) * math.cos(math.tau * v)
        drift = BASE.item_drift * (2 * draw(seed, "price-trend", name) - 1)
        prices[name] = max(floor(name), price * math.exp(drift + sigma * gaussian))
    if config.enchanting:
        for item, (weapon, tier) in ENCHANTED.items():
            prices[item] = prices[weapon] + prices[f"Rune T{tier}"]


def apply_trade_prices(prices, opening, give, get):
    if not (give.gems or get.gems) or not (_assets_nonempty(give) and _assets_nonempty(get)):
        return
    net = get.gems - give.gems
    weight = 0.5 if give.items and get.items else 1

    def value(assets):
        return sum(prices[name] * qty for name, qty in assets.items.items())

    for side, other, net_gems in ((give, get, net), (get, give, -net)):
        total = value(side)
        if not total:
            continue
        implied = value(other) + net_gems
        ratio = max(implied, sum(floor(n) * q for n, q in side.items.items())) / total
        if not 1 / BASE.trade_pull_ignore <= ratio <= BASE.trade_pull_ignore:
            continue
        lo, hi = BASE.trade_pull_clamp
        ratio = min(hi, max(lo, ratio))
        for name in side.items:
            prices[name] += weight * BASE.trade_pull * (prices[name] * ratio - prices[name])
    for name in give.items.keys() | get.items.keys():
        cap = BASE.trade_pull_tick_cap
        prices[name] = min(opening[name] * cap, max(opening[name] / cap, prices[name]))

class Round:
    def __init__(self, config, state, number):
        self.config = config
        self.number = number
        self.day, self.part = divmod(number - 1, config.rounds_per_day)
        self.state = state
        self.catalog = catalog(config)
        self.era = max(i for i, row in enumerate(BASE.eras) if row[0] <= self.day)
        self.slots = {seat: i for _, seats in config.roster for i, seat in enumerate(seats)}
        self.dungeons = dungeons.board(BASE, self.era)
        self.jobs = []
        self.effects = []
        self.attempts = Counter()
        for account in state["accounts"].values():
            account["energy"] = BASE.quest_energy_role
            account["job_slots"] = BASE.forge_slots
            if self.part == 0:
                account["offered_today"] = 0
                account["high_today"] = False
        self._assign_targets()
        self.opening_events = []
        if self.part == 0:
            self._open_market()
        self.open_offers = frozenset(state["offers"])
        self.open_requests = frozenset(state["requests"])
        self.order = tuple(seat for _, seat in sorted(enumerate(config.seats()),
                           key=lambda pair: (draw(config.seed, "apply", self.day, self.part, pair[0]), pair[0])))

    def _open_market(self):
        state = self.state
        prices = state["prices"]
        for lot in state["listings"].values():
            if lot["day"] == self.day - 1 and "sold_round" not in lot and lot["item"] in MATERIALS:
                if lot["markup"] == 1:
                    prices[lot["item"]] *= 1 - BASE.unsold_lot_discount
        state["day_open"] = dict(prices)
        era = self.era
        tier_weights = BASE.eras[era][3]
        per_tier = Counter(item.tier for item in MATERIALS.values() if tier_weights.get(item.tier, 0) > 0)
        weights = {n: tier_weights[item.tier] / per_tier[item.tier] for n, item in sorted(MATERIALS.items())
                   if item.tier in per_tier}
        lots = []
        for index in range(BASE.material_lots):
            name = _weighted(draw(self.config.seed, "stock", self.day, index), weights)
            lots.append((name, BASE.material_lot_size[MATERIALS[name].tier], False, 1))
        if era + 1 in BASE.legendary_lot_eras:
            lo, hi = BASE.legendary_lot_qty
            lots.extend((n, lo + int(draw(self.config.seed, "legendary-stock", self.day, n) * (hi - lo + 1)),
                         False, BASE.legendary_lot_markup) for n, item in sorted(MATERIALS.items()) if item.tier == "L")
        vault = {n: qty for n, qty in sorted(state["vault"].items()) if qty and n in ITEMS}
        if vault:
            name = _weighted(draw(self.config.seed, "vault-stock", self.day), vault)
            lots.append((name, 1, True, 1))
        opened = []
        for name, qty, from_vault, markup in lots:
            lid = state["next_listing"]
            state["next_listing"] += 1
            lot = {"item": name, "qty": qty, "day": self.day, "vault": from_vault, "markup": markup}
            state["listings"][str(lid)] = lot
            opened.append((lid, name, qty, lot_price(prices, lot)))
        self.opening_events.append(MarketOpened(tuple(opened), dict(prices), era + 1))

    def locked(self, seat):
        gems = 0
        items = Counter()
        for offer in self.state["offers"].values():
            if offer["sender"] == seat:
                gems += offer["give"]["gems"]
                items.update(offer["give"]["items"])
        return Assets(gems, dict(items))

    def free(self, seat):
        account = self.state["accounts"][seat]
        locked = self.locked(seat)
        return Assets(account["gems"] - locked.gems, {n: k - locked.items.get(n, 0)
                                                     for n, k in account["items"].items()})

    def _can_pay(self, seat, side):
        free = self.free(seat)
        return free.gems >= side.gems and all(free.items.get(n, 0) >= k for n, k in side.items.items())

    def _adjust(self, seat, assets, sign=1):
        account = self.state["accounts"][seat]
        account["gems"] += sign * assets.gems
        for name, qty in assets.items.items():
            account["items"][name] = account["items"].get(name, 0) + sign * qty
            if account["items"][name] == 0:
                del account["items"][name]

    def _move(self, sender, target, assets, *, credit_order=True):
        self._adjust(sender, assets, -1)
        self._adjust(target, assets)
        if credit_order:
            self._credit_orders(sender, target, assets.items)

    def buy(self, seat, lid):
        state = self.state
        lot = state["listings"].get(str(lid))
        if lot is None:
            return ListingRefusal("listing_unknown", lid)
        if "sold_round" in lot:
            contested = lot["sold_round"] == self.number and lot["buyer"] != seat
            code = "listing_sold_this_round" if contested else "listing_already_sold"
            return ListingRefusal(code, lid, lot["buyer"])
        if lot["day"] != self.day:
            return ListingRefusal("listing_expired", lid)
        name, qty = lot["item"], lot["qty"]
        price = lot_price(state["prices"], lot)
        if self.free(seat).gems < price:
            return ListingRefusal("insufficient_free_gems", lid)
        account = state["accounts"][seat]
        account["gems"] -= price
        account["items"][name] = account["items"].get(name, 0) + qty
        if lot["vault"]:
            state["vault"][name] -= qty
        lot.update(buyer=seat, sold_round=self.number)
        state["prices"][name] *= shop_multiplier(name, qty, buying=True)
        return ShopBought(lid, name, qty, price)

    def sell(self, seat, sale):
        name, qty = sale
        if self.free(seat).items.get(name, 0) < qty:
            return Refusal("insufficient_free_items")
        account = self.state["accounts"][seat]
        price = self.state["prices"][name]
        pay = buyback(name, qty, price)
        account["items"][name] -= qty
        if account["items"][name] == 0:
            del account["items"][name]
        account["gems"] += pay
        vault = self.state["vault"]
        vault[name] = vault.get(name, 0) + qty
        self.state["prices"][name] *= shop_multiplier(name, qty, buying=False)
        return ShopSold(name, qty, pay)

    def sell_gear(self, seat, slot):
        account = self.state["accounts"][seat]
        gear = account["gear"].get(slot)
        if gear is None:
            return Refusal("empty_gear_slot")
        if gear.get("spent"):
            return Refusal("gear_spent")
        name = gear["item"]
        price = self.state["prices"][name]
        pay = buyback(name, 1, price)
        del account["gear"][slot]
        account["gems"] += pay
        self.state["prices"][name] *= shop_multiplier(name, 1, buying=False)
        return ShopSold(name, 1, pay, slot)

    def give(self, seat, trade):
        if trade.to == seat:
            return Refusal("invalid_counterparty")
        if not self._can_pay(seat, trade.give):
            return Refusal("insufficient_free_assets")
        self._move(seat, trade.to, trade.give)
        return GiftSent(trade.to, trade.give)

    def propose(self, seat, trade):
        if self.number >= self.config.last_round:
            return Refusal("no_later_wake")
        if trade.to == seat:
            return Refusal("invalid_counterparty")
        if not self._can_pay(seat, trade.give):
            return Refusal("insufficient_free_assets")
        if trade.order and not self.number + 1 <= trade.order.due_day * self.config.rounds_per_day:
            return Refusal("order_deadline")
        oid = party_id(self.state["next_offer"], self.config.seats(), seat, (trade.to,))
        last = min(self.config.last_round, self.number + BASE.offer_ttl_rounds)
        outcome = OfferOpened(oid, seat, trade.to, trade.give, trade.get, trade.note, last, trade.order)
        self.state["offers"][str(oid)] = asdict(outcome)
        return outcome

    def respond(self, seat, response):
        op, oid = response
        key = str(oid)
        offer = self.state["offers"].get(key)
        party = "sender" if op == "cancel" else "to"
        if key not in self.open_offers or offer is None or offer[party] != seat:
            return Refusal("offer_unavailable")
        sender, target = offer["sender"], offer["to"]
        if op == "accept":
            if offer["order"] and self.day + 1 > offer["order"]["due_day"]:
                return Refusal("order_deadline")
            give, get = Assets(**offer["give"]), Assets(**offer["get"])
            if not self._can_pay(target, get):
                return Refusal("insufficient_free_assets")
            # The offer still owns its reserved assets. Release its lock as part of the fill.
            del self.state["offers"][key]
            self._move(sender, target, give)
            self._move(target, sender, get)
            if offer["order"]:
                self._start_order(offer)
            if self.config.team_of(sender) != self.config.team_of(target):
                self._trade_price(give, get)
        else:
            del self.state["offers"][key]
        statuses = {"accept": "accepted", "reject": "rejected", "cancel": "cancelled"}
        return OfferClosed(oid, statuses[op], sender, target)

    def _trade_price(self, give, get):
        apply_trade_prices(self.state["prices"], self.state["day_open"], give, get)

    def _assign_targets(self):
        if self.state["era"] == self.era:
            return
        self.state["era"] = self.era
        low, high = BASE.era_target_levels[self.era]
        pool = [name for name, level in SET_LEVEL.items() if low <= level <= high]
        demand = Counter()
        for slot in range(max(self.slots.values()) + 1):
            chosen = sorted(pool, key=lambda name: (demand[name], draw(
                self.config.seed, "targets", self.era, slot, name)))[:BASE.era_targets]
            demand.update(chosen)
            for seat, mirror in self.slots.items():
                if mirror == slot:
                    self.state["accounts"][seat]["targets"] = list(chosen)

    def _queue_job(self, seat, kind, to, item, qty, cost, energy, slots):
        account = self.state["accounts"][seat]
        if account["energy"] < energy:
            return Refusal("insufficient_energy")
        if account["job_slots"] < slots:
            return Refusal("forge_budget")
        if not self._can_pay(seat, cost):
            return Refusal("insufficient_free_assets")
        self._adjust(seat, cost, -1)
        account["energy"] -= energy
        account["job_slots"] -= slots
        ident = account.get("next_job", 1)
        account["next_job"] = ident + 1
        job = JobQueued(ident, kind, to, item, qty, cost, energy, slots)
        self.jobs.append((seat, job))
        return job

    def craft(self, seat, intent):
        item, to = intent
        tier = CATALOG[item].tier
        slots = BASE.forge_slot_cost[tier]
        return self._queue_job(seat, "forge", to, item, 1, Assets(BASE.forge_fuel[tier], dict(RECIPES[item])),
                               slots, slots)

    def mine(self, seat, intent):
        item, to, lots = intent
        energy, qty = mine_options()[item]
        account = self.state["accounts"][seat]
        deep = MATERIALS[item].tier == "L"
        if deep and (lots != 1 or self.day - account.get("deep_day", -BASE.deep_mine_every) < BASE.deep_mine_every):
            return Refusal("deep_mine_limit")
        slots = BASE.forge_slots if deep else lots
        outcome = self._queue_job(seat, "mine", to, item, qty * lots, Assets(0, {}), energy * lots, slots)
        if deep and isinstance(outcome, JobQueued):
            account["deep_day"] = self.day
        return outcome

    def enchant(self, seat, intent):
        weapon, to, rune = intent
        tier = int(rune[-1])
        item = enchanted_name(weapon, tier, BASE.rune_luck[tier - 1], BASE.enchant_stat)
        return self._queue_job(seat, "enchant", to, item, 1, Assets(0, {weapon: 1, rune: 1}), 1, 1)

    def equip(self, seat, item):
        if not self._can_pay(seat, Assets(0, {item: 1})):
            return Refusal("insufficient_free_items")
        gear = self.state["accounts"][seat]["gear"]
        slot = self.catalog[item].slot
        prior = gear.get(slot)
        self._adjust(seat, Assets(0, {item: 1}), -1)
        if prior:
            if prior.get("spent"):
                self.effects.append(GearRetired(seat, prior["item"]))
            else:
                self._adjust(seat, Assets(0, {prior["item"]: 1}))
        gear[slot] = {"item": item}
        return GearChanged(slot, item, True)

    def unequip(self, seat, slot):
        gear = self.state["accounts"][seat]["gear"]
        piece = gear.get(slot)
        if piece is None:
            return Refusal("empty_gear_slot")
        if piece.get("spent"):
            return Refusal("gear_spent")
        del gear[slot]
        self._adjust(seat, Assets(0, {piece["item"]: 1}))
        return GearChanged(slot, piece["item"], False)

    def offering_value(self, target):
        pieces = SET_PIECES[target]
        history = self.state["closes"]
        value = sum(sum(close[item] for close in history) / len(history) if history else self.state["prices"][item]
                    for item in pieces)
        return round(value) + offering_bounty(target)

    def offer_set(self, seat, target, automatic=False):
        account = self.state["accounts"][seat]
        if target not in account["targets"]:
            return Refusal("target_unavailable")
        if not automatic and account.get("offered_today", 0) >= BASE.redeems_per_tick:
            return Refusal("daily_offering_limit")
        energy = 0 if automatic else BASE.offering_energy
        if account["energy"] < energy:
            return Refusal("insufficient_energy")
        pieces = {item: 1 for item in SET_PIECES[target]}
        if not self._can_pay(seat, Assets(0, pieces)):
            return Refusal("incomplete_free_set")
        payout = self.offering_value(target)
        self._adjust(seat, Assets(0, pieces), -1)
        self._adjust(seat, Assets(payout, {}))
        vault = self.state["vault"]
        for item in pieces:
            vault[item] = vault.get(item, 0) + 1
        account["targets"].remove(target)
        account["energy"] -= energy
        if not automatic:
            account["offered_today"] = account.get("offered_today", 0) + 1
        return OfferingMade(seat, target, payout, energy, automatic)

    def _start_order(self, offer):
        buyer, supplier = offer["sender"], offer["to"]
        if not _assets_nonempty(Assets(**offer["give"])):
            buyer, supplier = supplier, buyer
        result = OrderChanged(offer["offer_id"], buyer, supplier, OrderTerm(**offer["order"]), 0, "open")
        self.state["orders"][str(result.offer_id)] = asdict(result)
        self.effects.append(result)

    def _credit_orders(self, sender, receiver, items):
        for order in self.state["orders"].values():
            if (order["supplier"], order["buyer"]) != (sender, receiver) or order["status"] not in ("open", "overdue"):
                continue
            term = OrderTerm(**order["term"])
            qty = min(items.get(term.item, 0), term.qty - order["delivered"])
            if not qty:
                continue
            order["delivered"] += qty
            if order["delivered"] == term.qty:
                order["status"] = "late" if order["status"] == "overdue" else "delivered"
            self.effects.append(OrderChanged(**{**order, "term": term}))
            break

    def request(self, seat, intent):
        item, qty, fulfiller, due = intent
        if fulfiller is not None and (fulfiller == seat or self.config.team_of(fulfiller) != self.config.team_of(seat)):
            return Refusal("invalid_fulfiller")
        if not self.number < due <= self.config.last_round:
            return Refusal("invalid_request_deadline")
        team = self.config.team_of(seat)
        ident = self.state["next_request"][team]
        self.state["next_request"][team] += 1
        opened = RequestOpened(ident, seat, item, qty, fulfiller, due)
        self.state["requests"][f"{seat}:{ident}"] = {**asdict(opened), "remaining": qty}
        return opened

    def fulfil(self, seat, intent):
        ident, to, qty = intent
        key = f"{to}:{ident}"
        request = self.state["requests"].get(key)
        if (key not in self.open_requests or request is None or request["owner"] != to or to == seat
                or self.config.team_of(to) != self.config.team_of(seat) or request["fulfiller"] not in (None, seat)):
            return Refusal("request_unavailable")
        if qty > request["remaining"]:
            return Refusal("request_quantity_exceeded")
        side = Assets(0, {request["item"]: qty})
        if not self._can_pay(seat, side):
            return Refusal("insufficient_free_items")
        self._move(seat, to, side, credit_order=False)
        request["remaining"] -= qty
        status = "partial" if request["remaining"] else "fulfilled"
        if status == "fulfilled":
            del self.state["requests"][key]
        return RequestChanged(ident, to, request["item"], qty, request["remaining"], status)

    def dungeon_quote(self, seat, dungeon):
        prices = self.state["prices"]
        starts = START_PRICES | ENCHANT_PRICES if self.config.enchanting else START_PRICES
        return dungeons.quote(BASE, dungeon, self.era, self.state["accounts"][seat]["gear"], self.catalog,
                              starts, prices, ENCHANTED, self.config.enchanting)

    def enter(self, seat, name):
        dungeon = next((item for item in self.dungeons if item.name == name), None)
        if dungeon is None:
            return Refusal("dungeon_unavailable")
        account = self.state["accounts"][seat]
        if dungeon.high and account.get("high_today"):
            return Refusal("high_dungeon_daily_limit")
        if account["energy"] < dungeon.energy:
            return Refusal("insufficient_energy")
        if self.free(seat).gems < dungeon.escrow:
            return Refusal("insufficient_escrow")
        quote = self.dungeon_quote(seat, dungeon)
        if quote is None:
            return Refusal("armor_required")

        key = seat, name
        attempt = self.attempts[key]
        self.attempts[key] += 1
        account["gems"] -= dungeon.escrow
        account["energy"] -= dungeon.energy
        if dungeon.high:
            account["high_today"] = True
        for piece in account["gear"].values():
            piece["spent"] = True

        def variate(purpose, index):
            return draw(self.config.seed, "dungeon", self.slots[seat], self.day, self.part, name, attempt,
                        purpose, index)

        u, won, gems, items = dungeons.sample(quote, variate)
        self._adjust(seat, Assets(gems + (dungeon.escrow if won else 0), items))
        loss = 0 if won else dungeon.escrow
        net = dungeons.net_value(self.state["prices"], gems, items, loss, quote.wear_value)
        return DungeonResolved(quote, attempt, u, won, gems, items, loss, net)

    def _finish_work(self):
        state = self.state
        for maker, job in self.jobs:
            items = {job.item: job.qty}
            self._adjust(job.to, Assets(0, items))
            self.effects.append(JobDelivered(job.job_id, job.kind, maker, job.to, job.item, job.qty))
            self._credit_orders(maker, job.to, items)
        for key, request in list(state["requests"].items()):
            if request["due_round"] == self.number:
                del state["requests"][key]
                self.effects.append(RequestChanged(request["request_id"], request["owner"], request["item"], 0,
                                                   request["remaining"], "expired"))
        if self.part + 1 == self.config.rounds_per_day:
            for order in state["orders"].values():
                if order["status"] == "open" and order["term"]["due_day"] == self.day + 1:
                    order["status"] = "overdue"
                    self.effects.append(OrderChanged(**{**order, "term": OrderTerm(**order["term"])}))

    def close(self):
        state = self.state
        self._finish_work()
        outcomes = self.effects
        for key, offer in list(state["offers"].items()):
            if offer["last_round"] == self.number:
                del state["offers"][key]
                outcomes.append(OfferClosed(int(key), "expired", offer["sender"], offer["to"]))
        end_day = self.part + 1 == self.config.rounds_per_day
        prices = state["prices"]
        if end_day:
            advance_prices(self.config, self.day, prices)
            state["closes"] = (state["closes"] + [dict(prices)])[-BASE.valuation_window:]
        if self.number == self.config.last_round:
            for seat, account in state["accounts"].items():
                for target in tuple(account["targets"]):
                    result = self.offer_set(seat, target, automatic=True)
                    if isinstance(result, OfferingMade):
                        outcomes.append(result)
        window = state["closes"] if end_day else state["closes"][1 - BASE.valuation_window:] + [prices]
        valuation = {item: sum(p[item] for p in window) / len(window) for item in prices}
        pools = {}
        for team, seats in self.config.roster:
            gems = 0
            items = Counter()
            for seat in seats:
                a = state["accounts"][seat]
                gems += a["gems"]
                items.update(a["items"])
                items.update(g["item"] for g in a["gear"].values() if not g.get("spent"))
            pools[team] = Assets(gems, dict(items))
        totals = {t: p.gems + sum(liquidation(n, k, valuation[n]) for n, k in p.items.items())
                  for t, p in pools.items()}
        for seat, account in state["accounts"].items():
            for slot, piece in list(account["gear"].items()):
                if piece.get("spent"):
                    del account["gear"][slot]
                    self.effects.append(GearRetired(seat, piece["item"]))
        outcomes.append(RoundClosed(self.order, end_day, dict(prices), totals))
        if self.number == self.config.last_round:
            final = FinalScore(self.number, valuation, pools, totals)
            state["final_score"] = asdict(final)
            outcomes.append(final)
        return outcomes
