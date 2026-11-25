"""The stage 1 rule tables (docs/economy-spec.md). Every number the engine or the manual uses comes from here.

The tables are provisional; stage 2 calibrates them. Their fingerprint is pinned in every journal, so a run can never
mix two versions of the rules.
"""

import hashlib
import json
from types import MappingProxyType as _ro

RAW = ("grain", "flax", "timber", "clay")
BASE_PROCESSED = ("bread", "cloth", "bricks", "furniture")
PROCESSED = BASE_PROCESSED + ("wine",)
BASE_GOODS = RAW + BASE_PROCESSED
GOODS = RAW + PROCESSED                          # coin is kept apart: it is money, and debt applies to it
BASE_TRADABLE = BASE_GOODS + ("coin",)
TRADABLE = GOODS + ("coin",)
PRICE = _ro({**{g: 1 for g in RAW}, **{g: 3 for g in BASE_PROCESSED}, "wine": 6, "coin": 1})

EXTRACTORS = _ro({"farm": "grain", "flax field": "flax", "woodlot": "timber", "clay pit": "clay"})
BASE_PROCESSORS = _ro({
    "bakery": (("grain",), "bread"),
    "weavery": (("flax",), "cloth"),
    "kiln": (("clay",), "bricks"),
    "joinery": (("timber",), "furniture"),
})
WINERY = "winery"
PROCESSORS = _ro({**BASE_PROCESSORS, WINERY: (("grain", "furniture"), "wine")})
BUILDING_TYPES = tuple(EXTRACTORS) + tuple(BASE_PROCESSORS)
TYPES = BUILDING_TYPES + ("house",)
GUILD_HALL = "guild hall"
ALL_TYPES = TYPES + (GUILD_HALL, WINERY)
MAX_LEVEL = 3
CASTLE_MAX_LEVEL = 3

MONUMENT_BONUS_PCT = 5                          # book value at completion: cost + 5% (rounded down)
TAVERN_PRICE = 9                                # reference price (6) x order premium (90/60 = 1.5)
TAVERN_QUOTA_PER_SEAT = 3                       # same quota rule as traders.QUOTA_PER_SEAT
MONUMENTS = _ro({
    "market": _ro({"castle_level": 2, "multiple": 1, "needs_wine": False, "repeatable": False, "min_contributors": 2}),
    "tavern": _ro({"castle_level": 2, "multiple": 1, "needs_wine": True, "repeatable": False, "min_contributors": 2}),
})

SLOTS = _ro({1: 2, 2: 4, 3: 6})                 # worker slots by building level
RATE = _ro({1: 2, 2: 3, 3: 4})                  # output per staffed worker
UPKEEP = _ro({1: 1, 2: 2, 3: 3})                # coin per day, owed only by a staffed building

HOUSE_NEEDS = _ro({0: _ro({}), 1: _ro({"bread": 1}), 2: _ro({"bread": 1, "cloth": 1}),
                   3: _ro({"bread": 2, "cloth": 1, "furniture": 1})})
HOUSE_WORKERS = _ro({0: 0, 1: 2, 2: 5, 3: 9})
HOUSE_TAX = _ro({0: 0, 1: 1, 2: 3, 3: 7})
SUBSISTENCE = 2                                 # a seat always has at least this many workers

_COSTS = _ro({
    "house": (_ro({"timber": 2, "bricks": 2}), _ro({"timber": 3, "bricks": 4, "coin": 5}),
              _ro({"timber": 4, "bricks": 8, "coin": 10})),
    "extractor": (_ro({"timber": 3, "bricks": 1}), _ro({"timber": 4, "bricks": 4, "coin": 5}),
                  _ro({"timber": 6, "bricks": 8, "coin": 10})),
    "processor": (_ro({"timber": 3, "bricks": 2}), _ro({"timber": 5, "bricks": 6, "coin": 5}),
                  _ro({"timber": 8, "bricks": 10, "coin": 10})),
})


def goods_for(switches=None):
    return GOODS if (switches or {}).get("castle") else BASE_GOODS


def tradable_for(switches=None):
    return TRADABLE if (switches or {}).get("castle") else BASE_TRADABLE


def castle_max_level(switches=None):
    sw = switches or {}
    if sw.get("castle"):
        return CASTLE_MAX_LEVEL
    return 1 if sw.get("guild_halls") else 0


def kind(building_type):
    if building_type in (GUILD_HALL, WINERY):
        return "processor"
    if building_type not in TYPES:
        raise ValueError(f"unknown building type {building_type!r}")
    return "house" if building_type == "house" else "extractor" if building_type in EXTRACTORS else "processor"


def castle_l1_bill(n_seats):
    """E10 castle level 1 bill derived from existing tables: per agent, one L2 processor cost plus one order basket."""
    per = dict(ORDER_BASKET)
    for g, q in cost("bakery", 2).items():
        per[g] = per.get(g, 0) + q
    return {g: per[g] * n_seats for g in TRADABLE if g in per}


def castle_bill(level, n_seats):
    """Bill for castle level 1, 2 or 3: same per-agent bill as level 1."""
    if type(level) is not int or not 1 <= level <= CASTLE_MAX_LEVEL:
        raise ValueError(f"no castle level {level!r}")
    return castle_l1_bill(n_seats)


def monument_bill(monument_kind, n_seats, built_count=0):
    """Bill for a monument kind: multiple of castle_l1_bill(N) (x2 per prior copy if repeatable), plus wine=bread."""
    if monument_kind not in MONUMENTS:
        raise ValueError(f"unknown monument kind {monument_kind!r}")
    spec = MONUMENTS[monument_kind]
    scale = spec["multiple"] * (2 ** built_count if spec["repeatable"] else 1)
    bill = {g: q * scale for g, q in castle_l1_bill(n_seats).items()}
    if spec["needs_wine"]:
        bill["wine"] = bill["bread"]
    return {g: bill[g] for g in TRADABLE if g in bill}


def monument_book_value(bill):
    """Book value of a completed monument: reference value of what went in plus MONUMENT_BONUS_PCT% (rounded down)."""
    base = sum(q * PRICE[g] for g, q in bill.items())
    return base + (base * MONUMENT_BONUS_PCT) // 100


def cost(building_type, level):
    """A new dict: the cost of reaching `level` (1 = the build) for one building of this type."""
    if type(level) is not int or not 1 <= level <= MAX_LEVEL:
        raise ValueError(f"no level {level!r}")
    return dict(_COSTS[kind(building_type)][level - 1])


ACTIONS_PER_DAY = 4
MAX_QTY = 1_000_000
MESSAGES_PER_WAKE = 3
BROADCASTS_PER_WAKE = 1
MESSAGE_BYTES = 400
POST_BYTES = 800
NOTE_BYTES = 1_500
MAX_SUBSCRIPTIONS = 4
MESSAGE_EXPIRY_WAKES = 3
PENDING_INBOX = 24                              # E4: waiting direct messages a recipient can hold
GROUP_MAX = 4                                   # E6: a group message names 2 to min(4, N - 2) agents
GROUPS_PER_DAY = 1                              # E6: at most one group message a day (one of the day's messages)
# Maximum JSON container (list/dict) nesting depth of any signal expr or policy when/do/else.
# Derived from Python's default recursion limit (1000): the reply decoder (json.loads), journal/audit
# round-trips (json.dumps/json.loads), and indented observer export (pure-Python json._make_iterencode)
# recurse per JSON container (and copy.deepcopy uses 2 frames per container). Subtracting ~8 wrapper
# containers in replies/state/snapshots and ~100 call-stack frames leaves ~440 container levels for
# 2-frame walkers (~890 for 1-frame); 200 keeps a wide safety margin across every stage (decode, copy,
# export, audit, viewer) while allowing ~99 nested control blocks or 200 nested expression operators.
MAX_PROGRAM_DEPTH = 200
# A reply nests a program under about 8 containers (reply, settings, machine, policies, set, item, do, step). A reply
# deeper than that around the deepest valid program is refused at decode, as before E11 (then by RecursionError).
MAX_REPLY_DEPTH = MAX_PROGRAM_DEPTH + 8

ORDER_BASKET = _ro({"bread": 10, "cloth": 6, "furniture": 4})
ORDER_PAYOUT = 90
ORDER_WINDOW = 6                                # an order opened at the close of day d takes deliveries on d+1..d+6

START_BUILDINGS = (("house", 1), ("house", 1), ("farm", 1), ("bakery", 1))
START_STOCK = _ro({"bread": 10, "timber": 20, "bricks": 12})
START_COIN = 30
DAYS = 20

WAKE_BYTES = 32_000
WAKE_TOKENS = 8_000
# E10 (the owner, 2026-11-24): with machines on, the manual does not count at all; the wake alone (without its
# "Your machine" section) has these ceilings. Before E10 the manual counted inside them.
TOKENIZER = "o200k_base"


def open_orders(n_seats):
    return -(-n_seats // 3)


def tables():
    """Every rule value as a new plain copy: the fingerprint's input, and the manual's source. Changing the copy
    changes nothing. Every value the engine reads is here, including derived ones (the order board for each N)."""
    return {
        "goods": {"raw": list(RAW), "processed": list(PROCESSED), "price": dict(PRICE)},
        "extractors": dict(EXTRACTORS), "processors": {k: [list(ins), out] for k, (ins, out) in PROCESSORS.items()},
        "max_level": MAX_LEVEL,
        "castle": {"max_level": CASTLE_MAX_LEVEL, "monument_bonus_pct": MONUMENT_BONUS_PCT,
                   "tavern": {"price": TAVERN_PRICE, "quota_per_seat": TAVERN_QUOTA_PER_SEAT},
                   "monuments": {k: dict(v) for k, v in MONUMENTS.items()}},
        "slots": dict(SLOTS), "rate": dict(RATE), "upkeep": dict(UPKEEP),
        "house": {"needs": {k: dict(v) for k, v in HOUSE_NEEDS.items()}, "workers": dict(HOUSE_WORKERS),
                  "tax": dict(HOUSE_TAX)},
        "subsistence": SUBSISTENCE,
        "costs": {k: [dict(c) for c in v] for k, v in _COSTS.items()},
        "limits": {"actions": ACTIONS_PER_DAY, "max_qty": MAX_QTY, "messages": MESSAGES_PER_WAKE,
                   "broadcasts": BROADCASTS_PER_WAKE, "message_bytes": MESSAGE_BYTES, "post_bytes": POST_BYTES,
                   "note_bytes": NOTE_BYTES, "subscriptions": MAX_SUBSCRIPTIONS,
                   "message_expiry_wakes": MESSAGE_EXPIRY_WAKES, "pending_inbox": PENDING_INBOX,
                   "group_max": GROUP_MAX, "groups_per_day": GROUPS_PER_DAY, "program_depth": MAX_PROGRAM_DEPTH, "reply_depth": MAX_REPLY_DEPTH},
        "orders": {"basket": dict(ORDER_BASKET), "payout": ORDER_PAYOUT, "window": ORDER_WINDOW,
                   "open_by_n": {n: open_orders(n) for n in range(1, 101)}},
        "start": {"buildings": [list(b) for b in START_BUILDINGS], "stock": dict(START_STOCK),
                  "coin": START_COIN},
        "days": DAYS,
        "wake": {"bytes": WAKE_BYTES, "tokens": WAKE_TOKENS, "tokenizer": TOKENIZER, "machines_count_manual": False},
    }


def fingerprint():
    return hashlib.sha256(json.dumps(tables(), sort_keys=True).encode("utf-8")).hexdigest()
