"""Three-layer private-world protocol for Headcount Bench by Open ERiDU.

Standalone and deterministic: standard library only, no engine import, no global random state.

Layer 1: `generate_salted_rules(season_salt, world_index)` perturbs the public rule table under HMAC-SHA256.
Layer 2: `sample_horizon(season_salt, world_index, low, high)` draws the last inference day.
Layer 3: `SUPPLY_CHAIN_SKIN` renames the whole world through a word permutation, so it is invertible on ANY text.

What the frozen engine can and cannot express (this bounds Layer 1):
- Prices are integers, because every ledger entry is an integer. The factor range 0.70 to 1.45 therefore moves a
  processed good (public price 3) to 2, 3 or 4, and leaves a raw good (public price 1) at 1.
- Recipes are fixed at one unit of each input per unit of output. The recipe-side perturbation is the yield per worker
  (`rate`), not the input count.
"""

import copy
import hashlib
import hmac
import json
import math
import re
from dataclasses import dataclass, field
from types import MappingProxyType

PROTOCOL = "openeridu-private-world-v1"

RAW = ("grain", "flax", "timber", "clay")
PROCESSED = ("bread", "cloth", "bricks", "furniture")
GOODS = RAW + PROCESSED + ("wine",)
RECIPES = MappingProxyType({
    "bread": ("grain",), "cloth": ("flax",), "bricks": ("clay",), "furniture": ("timber",),
    "wine": ("grain", "furniture"),
})

PRICE_FACTOR = (0.70, 1.45)              # log-uniform
COST_PERMILLE = (750, 1350)              # uniform, one draw per building kind and level
BASKET_PERMILLE = (750, 1350)
STOCK_PERMILLE = (900, 1300)
COIN_PERMILLE = (800, 1200)
RATE_TABLES = ((2, 3, 4), (2, 3, 5), (2, 4, 5), (2, 4, 6), (3, 4, 5), (3, 4, 6), (3, 5, 6))
MAX_DRAWS = 64

# The public v11 table. tests/test_outputs.py checks every value against the frozen eridu/rules.py and traders.py.
BASE_RULES = {
    "schema": PROTOCOL,
    "price": {"grain": 1, "flax": 1, "timber": 1, "clay": 1, "bread": 3, "cloth": 3, "bricks": 3, "furniture": 3,
              "wine": 6, "coin": 1},
    "costs": {
        "house": [{"timber": 2, "bricks": 2}, {"timber": 3, "bricks": 4, "coin": 5},
                  {"timber": 4, "bricks": 8, "coin": 10}, {"timber": 5, "bricks": 16, "coin": 15}],
        "extractor": [{"timber": 3, "bricks": 1}, {"timber": 4, "bricks": 4, "coin": 5},
                      {"timber": 6, "bricks": 8, "coin": 10}],
        "processor": [{"timber": 3, "bricks": 2}, {"timber": 5, "bricks": 6, "coin": 5},
                      {"timber": 8, "bricks": 10, "coin": 10}],
    },
    "rate": [2, 3, 4],
    "start_stock": {"bread": 10, "timber": 20, "bricks": 12},
    "start_coin": 30,
    "order_basket": {"bread": 10, "cloth": 6, "furniture": 4},
    "order_payout": 90,
    "tavern_price": 9,
    "pilgrims_prices": {"bread": 7, "wine": 14},
    "trader_price_steps": {"1": [2, 3], "3": [5, 6, 7]},
}


class RuleValidationError(ValueError):
    """A rule table breaks positivity, feasibility or a conservation law."""


# ---------------------------------------------------------------- deterministic stream

class _Stream:
    """HMAC-SHA256 in counter mode. Its output depends only on (salt, label, world_index)."""

    def __init__(self, salt, label, world_index):
        self._key = _salt_bytes(salt)
        self._head = f"{PROTOCOL}|{label}|{_index(world_index)}|"
        self._counter = 0

    def _u64(self):
        digest = hmac.new(self._key, f"{self._head}{self._counter}".encode("ascii"), hashlib.sha256).digest()
        self._counter += 1
        return int.from_bytes(digest[:8], "big")

    def randint(self, low, high):
        """Uniform integer in [low, high], unbiased (rejection sampling)."""
        span = high - low + 1
        limit = (1 << 64) - (1 << 64) % span
        while True:
            value = self._u64()
            if value < limit:
                return low + value % span

    def log_uniform_permille(self, low, high):
        unit = self._u64() / (1 << 64)
        return round(1000 * math.exp(math.log(low) + unit * (math.log(high) - math.log(low))))


def _salt_bytes(salt):
    raw = salt.encode("utf-8") if isinstance(salt, str) else salt
    if not isinstance(raw, (bytes, bytearray)) or not raw:
        raise ValueError("season_salt must be a non-empty str or bytes")
    return bytes(raw)


def _index(world_index):
    if isinstance(world_index, bool) or not isinstance(world_index, int) or world_index < 0:
        raise ValueError("world_index must be a non-negative integer")
    return world_index


# ---------------------------------------------------------------- layer 1: salted rule tables

def _scale(qty, permille):
    return max(1, (qty * permille + 500) // 1000)


def _trader_steps(price):
    """Whole-coin trader offers, always above the reference price. Reproduces the public steps at prices 1 and 3."""
    return [2, 3] if price == 1 else [-(-5 * price // 3), 2 * price, 7 * price // 3]


def _derive(rules):
    """Fill the prices that follow from others by the public ratios: order 3/2, tavern 3/2, pilgrims 7/3."""
    price = rules["price"]
    rules["order_payout"] = sum(q * price[g] for g, q in rules["order_basket"].items()) * 3 // 2
    rules["tavern_price"] = price["wine"] * 3 // 2
    rules["pilgrims_prices"] = {g: price[g] * 7 // 3 for g in ("bread", "wine")}
    rules["trader_price_steps"] = {str(p): _trader_steps(p) for p in sorted({price[g] for g in RAW + PROCESSED})}
    return rules


def _draw(stream):
    rules = copy.deepcopy(BASE_RULES)
    price = rules["price"]
    for good in GOODS:
        price[good] = _scale(price[good], stream.log_uniform_permille(*PRICE_FACTOR))
    price["wine"] = max(price["wine"], price["grain"] + price["furniture"] + 1)      # the two-input chain keeps a margin
    for levels in rules["costs"].values():
        for bill in levels:
            factor = stream.randint(*COST_PERMILLE)
            for good in bill:
                bill[good] = _scale(bill[good], factor)
    rules["rate"] = list(RATE_TABLES[stream.randint(0, len(RATE_TABLES) - 1)])
    for good in rules["order_basket"]:
        rules["order_basket"][good] = _scale(rules["order_basket"][good], stream.randint(*BASKET_PERMILLE))
    for good in rules["start_stock"]:
        rules["start_stock"][good] = _scale(rules["start_stock"][good], stream.randint(*STOCK_PERMILLE))
    rules["start_coin"] = _scale(rules["start_coin"], stream.randint(*COIN_PERMILLE))
    return _derive(rules)


def generate_salted_rules(season_salt, world_index):
    """The validated rule table of one private world. Same salt and index: the same table, on any machine."""
    stream = _Stream(season_salt, "rules", world_index)
    for _ in range(MAX_DRAWS):
        rules = _draw(stream)
        if rules == BASE_RULES:
            continue
        try:
            validate_rules(rules)
        except RuleValidationError:
            continue
        return rules
    raise RuleValidationError(f"no valid table for world {world_index} in {MAX_DRAWS} draws")


def rules_digest(rules):
    return hashlib.sha256(json.dumps(rules, sort_keys=True).encode("utf-8")).hexdigest()


def _positive_ints(value, where):
    if isinstance(value, dict):
        for key, item in value.items():
            _positive_ints(item, f"{where}.{key}")
    elif isinstance(value, list):
        for i, item in enumerate(value):
            _positive_ints(item, f"{where}[{i}]")
    elif isinstance(value, bool) or not isinstance(value, int) or value < 1:
        raise RuleValidationError(f"{where} must be a positive integer, got {value!r}")


def validate_rules(rules):
    """Raise RuleValidationError unless the table is positive, solvable from the start, and conserves value."""
    def need(ok, why):
        if not ok:
            raise RuleValidationError(why)

    need(set(rules) == set(BASE_RULES) and rules["schema"] == PROTOCOL, "unknown or missing rule sections")
    for section, value in rules.items():
        if section != "schema":
            _positive_ints(value, section)
    price = rules["price"]
    need(set(price) == set(BASE_RULES["price"]) and price["coin"] == 1, "coin is the unit of account: its price is 1")
    need({k: [sorted(b) for b in v] for k, v in rules["costs"].items()}
         == {k: [sorted(b) for b in v] for k, v in BASE_RULES["costs"].items()}, "a bill uses other goods")
    for section in ("start_stock", "order_basket", "pilgrims_prices"):
        need(set(rules[section]) == set(BASE_RULES[section]), f"{section} uses other goods")
    for kind, levels in rules["costs"].items():
        values = [sum(q * price[g] for g, q in bill.items()) for bill in levels]
        need(all(a < b for a, b in zip(values, values[1:])), f"{kind}: a higher level must cost more")
    rate = rules["rate"]
    need(len(rate) == 3 and rate[0] >= 2 and rate[0] < rate[1] < rate[2], "yields must rise with level, from at least 2")
    opening = {}                             # the first brick chain must be affordable from the starting stock
    for kind in ("extractor", "extractor", "processor"):
        for good, qty in rules["costs"][kind][0].items():
            opening[good] = opening.get(good, 0) + qty
    need(all(rules["start_stock"].get(g, 0) >= q for g, q in opening.items()), "the first chain is not affordable")
    need({str(price[g]) for g in RAW + PROCESSED} <= set(rules["trader_price_steps"]), "a price has no trader steps")
    for row in conservation_report(rules):
        need(row["residual"] == 0, f"{row['op']}: dS differs from dB + dC + dI")
        need({"transfer": row["dS"] == 0, "source": row["dS"] > 0, "sink": row["dS"] <= 0}[row["kind"]],
             f"{row['op']}: a {row['kind']} changed wealth by {row['dS']}")


def _apply(holding, coin=0, stock=None, paid=None):
    out = {"coin": holding["coin"] + coin, "stock": dict(holding["stock"]), "paid": dict(holding["paid"])}
    for bag, change in (("stock", stock), ("paid", paid)):
        for good, qty in (change or {}).items():
            out[bag][good] = out[bag].get(good, 0) + qty
    return out


def conservation_report(rules):
    """One row per economic operation: its kind and its exact effect on wealth.

    A transfer (build, upgrade) must leave wealth unchanged, a source must raise it, a sink must never raise it. dS is
    measured on total wealth, and dB, dC, dI on the components, so a nonzero residual exposes a leak.
    """
    price = rules["price"]
    value = lambda bag: sum(q * price[g] for g, q in bag.items())
    wealth = lambda h: sum(q * price[g] for g, q in [("coin", h["coin"]), *h["stock"].items(), *h["paid"].items()])
    start = {"coin": 1000, "stock": {g: 1000 for g in GOODS}, "paid": {}}
    rows = []

    def record(op, kind, before, **change):
        after = _apply(before, **change)
        d_b, d_c = value(after["paid"]) - value(before["paid"]), after["coin"] - before["coin"]
        d_i, d_s = value(after["stock"]) - value(before["stock"]), wealth(after) - wealth(before)
        rows.append({"op": op, "kind": kind, "dB": d_b, "dC": d_c, "dI": d_i, "dS": d_s,
                     "residual": d_s - (d_b + d_c + d_i)})
        return after

    for kind, levels in rules["costs"].items():
        held = start
        for level, bill in enumerate(levels, 1):
            goods = {g: -q for g, q in bill.items() if g != "coin"}
            held = record(f"{'build' if level == 1 else 'upgrade'} {kind} L{level}", "transfer", held,
                          coin=-bill.get("coin", 0), stock=goods, paid=bill)
        refund = {g: q // 2 for g, q in held["paid"].items() if g != "coin"}
        record(f"demolish {kind}", "sink", held, stock=refund, paid={g: -q for g, q in held["paid"].items()})
    for good in RAW:
        record(f"extract {good}", "source", start, stock={good: 1})
    for good, inputs in RECIPES.items():
        record(f"process {good}", "source", start, stock={good: 1, **{i: -1 for i in inputs}})
    record("settle order", "source", start, coin=rules["order_payout"],
           stock={g: -q for g, q in rules["order_basket"].items()})
    for good in RAW + PROCESSED:
        for offer in rules["trader_price_steps"].get(str(price[good]), []):
            record(f"sell {good} at {offer}", "source", start, coin=offer, stock={good: -1})
    record("sell wine to the tavern", "source", start, coin=rules["tavern_price"], stock={"wine": -1})
    for good, offer in rules["pilgrims_prices"].items():
        record(f"sell {good} to pilgrims", "source", start, coin=offer, stock={good: -1})
    return rows


# ---------------------------------------------------------------- layer 2: horizons and seeds

def sample_horizon(season_salt, world_index, low=70, high=130):
    """The last inference day of a world: uniform on the integers low to high, both included."""
    if any(isinstance(x, bool) or not isinstance(x, int) for x in (low, high)) or not 1 <= low <= high:
        raise ValueError("horizon bounds must be integers with 1 <= low <= high")
    return _Stream(season_salt, f"horizon:{low}:{high}", world_index).randint(low, high)


def derive_world_seed(season_salt, world_index):
    """The engine seed of a private world (seat order and trader visits)."""
    return _Stream(season_salt, "seed", world_index).randint(1, (1 << 31) - 1)


# ---------------------------------------------------------------- layer 3: isomorphic skins

_WORD = re.compile(r"[A-Za-z]+")


def _permutation(pairs):
    """Close an injective word map into a permutation, in lower, Title and UPPER case.

    `guild -> automation, automation -> orchestration` leaves `orchestration` without an image, so it takes the start of
    its chain, `guild`. The result maps the word set onto itself, one to one.
    """
    forward = dict(pairs)
    if len(forward) != len(pairs) or len(set(forward.values())) != len(pairs):
        raise ValueError("a skin must map distinct words to distinct words")
    if not all(_WORD.fullmatch(w) and w.islower() and len(w) > 1 for pair in pairs for w in pair):
        raise ValueError("skin words are lower-case ASCII letters")
    back = {new: old for old, new in forward.items()}
    for word in [w for w in back if w not in forward]:
        first = back[word]
        while first in back:
            first = back[first]
        forward[word] = first
    return {case(old): case(new) for old, new in forward.items() for case in (str.lower, str.capitalize, str.upper)}


@dataclass(frozen=True)
class Skin:
    """A lossless renaming of the world.

    Text is split into maximal runs of ASCII letters and each run is replaced through a permutation. The images are
    letter runs too, so the output splits at the same places, and `inverse(forward(x)) == x` holds for every string.
    """
    name: str
    setting: str
    pairs: tuple = ()
    _forward: dict = field(init=False, repr=False, compare=False)
    _inverse: dict = field(init=False, repr=False, compare=False)

    def __post_init__(self):
        table = _permutation(self.pairs)
        object.__setattr__(self, "_forward", table)
        object.__setattr__(self, "_inverse", {new: old for old, new in table.items()})

    def forward(self, text):
        """Canonical (engine) wording to this skin's wording."""
        return _WORD.sub(lambda m: self._forward.get(m[0], m[0]), text)

    def inverse(self, text):
        """This skin's wording back to canonical wording."""
        return _WORD.sub(lambda m: self._inverse.get(m[0], m[0]), text)

    def forward_obj(self, obj):
        return _map_strings(obj, self.forward)

    def inverse_obj(self, obj):
        """Decoded JSON back to canonical wording. Decode first: in raw JSON, `\\n` would glue an `n` to a word."""
        return _map_strings(obj, self.inverse)

    def term_map(self):
        """{engine term: this skin's term} for every named good, building and project."""
        return {term: self.forward(term) for term in ENGINE_TERMS}


def _map_strings(obj, fn):
    if isinstance(obj, str):
        return fn(obj)
    if isinstance(obj, list):
        return [_map_strings(x, fn) for x in obj]
    if isinstance(obj, dict):
        return {fn(k): _map_strings(v, fn) for k, v in obj.items()}
    return obj


ENGINE_TERMS = GOODS + (
    "coin", "farm", "flax field", "woodlot", "clay pit", "bakery", "weavery", "kiln", "joinery", "winery", "house",
    "guild hall", "guild_hall", "castle", "market", "tavern", "town hall", "church", "temple", "watchtower",
    "great house", "pilgrims", "settlement", "trader", "monument",
)

ROMAN_COASTAL_SKIN = Skin("roman_coastal", "a Roman coastal settlement")

SUPPLY_CHAIN_SKIN = Skin("supply_chain", "an industrial supply-chain and logistics consortium", (
    # goods
    ("grain", "silicon"), ("flax", "quartz"), ("timber", "steel"), ("clay", "bauxite"), ("bread", "chips"),
    ("cloth", "optics"), ("bricks", "modules"), ("brick", "module"), ("furniture", "racks"), ("wine", "batteries"),
    ("coin", "funds"),
    # buildings
    ("farm", "refinery"), ("farms", "refineries"), ("woodlot", "steelmill"), ("bakery", "fab"), ("bakeries", "fabs"),
    ("weavery", "lensworks"), ("kiln", "smelter"), ("kilns", "smelters"), ("joinery", "rackshop"),
    ("winery", "gigafactory"), ("wineries", "gigafactories"), ("house", "warehouse"), ("houses", "warehouses"),
    ("housing", "warehousing"), ("guild", "automation"), ("hall", "hub"), ("halls", "hubs"),
    ("automation", "orchestration"),         # the engine's own prose says "automation": it moves one word along
    # projects and actors
    ("castle", "datacenter"), ("castles", "datacenters"), ("market", "clearinghouse"), ("tavern", "showroom"),
    ("town", "network"), ("church", "certifier"), ("temple", "expo"), ("pilgrims", "integrators"),
    ("pilgrim", "integrator"), ("watchtower", "uplink"), ("watchtowers", "uplinks"), ("tower", "relay"),
    ("towers", "relays"), ("great", "hyperscale"), ("monument", "megaproject"), ("monuments", "megaprojects"),
    ("settlement", "consortium"), ("settlements", "consortia"), ("trader", "broker"), ("traders", "brokers"),
    ("civic", "corporate"), ("eat", "draw"), ("eats", "draws"), ("eridu", "nexus"), ("roman", "industrial"),
    ("coastal", "logistics"),
))

SKINS = MappingProxyType({s.name: s for s in (ROMAN_COASTAL_SKIN, SUPPLY_CHAIN_SKIN)})
