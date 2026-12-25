"""The manual and the constant-size wake (docs/economy-spec.md, section 9).

`manual()` is the system text: the same for every seat and every day. `render()` builds one seat's wake from the
opening snapshot. Every section has a byte budget and packs its items in a fixed order, so the wake can never pass the
ceilings, at any N. The wake records the byte span of every item whose delivery must be proved (messages, posts,
the note, listings and refusal reports), and the list of items to mark as shown once the send is proved.
"""

import json
from collections import defaultdict
from dataclasses import dataclass, field
from functools import lru_cache

from . import automation as A
from . import engine as E
from . import machine as M
from . import rules as R
from . import traders as T

BUDGET = {"manual": 7_800, "time": 300, "state": 3_200, "digest": 2_600, "roster": 2_400, "orders": 1_400,
          "traders": 700, "automation": 2_400, "catalog": 900,
          "posts": 3_000, "inbox": 6_000, "log": 1_300}
INBOX = {"direct": 3_800, "broadcast": 1_700, "notices": 500}
DIRECT_MAX, BROADCAST_MAX, ROSTER_CONTACTS, ROSTER_ROTATION = 8, 4, 8, 4
LOG_LINES, LOG_REFUSALS = 30, 10
ORDERS_FULL, ORDER_IDS = 6, 20
MARK = 60                                   # bytes kept back in each section for its omission marker
FRAMING_TOKENS = 120                        # room for a backend's framing around manual and wake (agy's is the largest)
# E10 (the owner, 2026-11-24): with machines on, the manual does not count toward the wake's ceilings (rules.py), so
# its bytes go to the settlement's signal list.
BUDGET_MACHINES = {**BUDGET, "manual": 0, "catalog": BUDGET["catalog"] + BUDGET["manual"]}
assert sum(BUDGET.values()) == sum(BUDGET_MACHINES.values()) == R.WAKE_BYTES


def budgets(switches):
    """The byte budget table for a game's switches."""
    return BUDGET_MACHINES if (switches or {}).get("machines") else BUDGET


def _b(text):
    return len(text.encode("utf-8"))


@lru_cache(maxsize=1)
def _manual_tokens(key=()):
    return count_tokens(manual(dict(key)))[0]


def count_tokens(text):
    """(tokens, exact): the pinned tokenizer's count. tiktoken is required: a byte-count stand-in would trim
    differently, so the same fingerprint could render different wakes (Sol, prototype review 8)."""
    import tiktoken
    return len(tiktoken.get_encoding(R.TOKENIZER).encode(text, disallowed_special=())), True


def tokenizer_id():
    """For the fingerprint: the tokenizer's package version and encoding."""
    from importlib.metadata import version
    return f"tiktoken {version('tiktoken')} {R.TOKENIZER}"


@dataclass
class Wake:
    seat: str
    day: int
    prompt: str
    spans: dict = field(default_factory=dict)      # item key -> (start, end) byte offsets in the prompt
    shown: dict = field(default_factory=dict)      # what to mark as shown once the send is proved
    omitted: dict = field(default_factory=dict)    # section -> items left out
    counts_manual: bool = True                      # False under machines: the ceilings apply to the wake alone
    world_bytes: int | None = None                  # bytes the byte cap applies to (without "Your machine" when machines is on)
    world_tokens: int | None = None                 # tokens the token cap applies to (without "Your machine" when machines is on)


class _Section:
    """Lines packed under a byte budget. An item that does not fit is left out and counted."""

    def __init__(self, title, budget):
        self.title, self.budget, self.lines, self.keys, self.left_out = title, budget, [], [], 0
        self.used = _b(f"## {title}\n")

    def add(self, line, key=None, body=None, force=False):
        """`body` is the delivered text at the end of the line: its span is what proves delivery. A `force` line is
        never left out (the caller has sized it)."""
        size = _b(line) + 1
        if not force and self.budget is not None and self.used + size > self.budget - MARK:
            self.left_out += 1
            return False
        self.lines.append(line)
        self.keys.append((key, body))
        self.used += size
        return True


# ---------------------------------------------------------------- the manual

# The manual's examples. tests/test_manual_examples.py saves and runs each one, so the manual teaches only what works.
MANUAL_EXAMPLES = {
    "one_policy": {
        "name": "cloth_trader_handoff",
        "when": ["and", ["trader_open"], ["has_request", "Agent-4", "cloth"]],
        "do": [["give", "Agent-4", "cloth", 6], ["wake", "medium"]],
    },
    "whole_program": {
        "reserves": {"bread": 4, "coin": 5},
        "signals": {"set": [
            {"name": "can_build_kiln", "kind": "computed", "expr": ["can_afford", "kiln"]},
            {"name": "sent_cloth", "kind": "pulse"},
            {"name": "deliveries", "kind": "counter", "initial": 0},
        ]},
        "policies": {"set": [
            {"name": "staff_order", "when": True,
             "do": [["priority", ["farm", "bakery", "clay pit", "kiln", "woodlot", "flax field", "weavery", "joinery"]]]},
            {"name": "deliver_bread", "when": ["and", ["exists", ["first_order", "bread"]],
                                               [">", ["-", ["stock", "bread"], ["reserve", "bread"]], 0]],
             "do": [["deliver", ["first_order", "bread"], "bread",
                     ["min", ["-", ["stock", "bread"], ["reserve", "bread"]],
                      ["order_needs", ["first_order", "bread"], "bread"]]],
                    ["add_signal", "deliveries", 1]]},
            {"name": "sell_cloth", "when": ["and", ["exists", ["best_trader", "cloth"]],
                                            [">", ["trader_price", "cloth"], 3],
                                            [">", ["stock", "cloth"], 2]],
             "do": [["sell", ["best_trader", "cloth"], "cloth",
                     ["min", ["-", ["stock", "cloth"], 2], ["trader_avail", "cloth"]]]]},
            {"name": "build_kiln", "when": ["and", ["==", ["count_ge", "kiln", 1], 0], ["sig", "can_build_kiln"]],
             "do": [["build", "kiln"]]},
            {"name": "durable_handoff", "when": ["and", ["sig", "Agent-2/can_build_kiln"], [">=", ["stock", "cloth"], 4]],
             "do": [["give", "Agent-2", "cloth", 4], ["pulse", "sent_cloth"]]},
        ]},
    },
    "need_cloth": {"name": "need_cloth", "kind": "computed", "expr": ["<", ["stock", "cloth"], 6]},
    "supply_a1": {"name": "supply_a1", "when": ["sig", "Agent-1", "need_cloth"], "do": [["give", "Agent-1", "cloth", 6]]},
    "bread_duty": {"name": "bread_duty", "kind": "latch"},
    "no_duty": ["not", ["sig", "Agent-2", "bread_duty"]],
    "votes": ["count_seats", ["sig", ["this_seat"], "yes"]],
    "half": ["//", ["seat_count"], 2],
    "one_policy_awake": {                                      # example 1 without the wake (the no-sleep arm)
        "name": "cloth_trader_handoff",
        "when": ["and", ["trader_open"], ["has_request", "Agent-4", "cloth"]],
        "do": [["give", "Agent-4", "cloth", 6]],
    },
    "fund_a2": {"name": "fund_a2", "when": ["sig", "Agent-2", "need_compute"], "do": [["compute", "Agent-2", 2]]},
    "failing": {"name": "failing", "kind": "computed", "expr": [">", ["refused_all", 1], 3]},
    "wake_failing": {"signals": ["failing"], "from": "any", "source": "any"},
    "lost_races": {"name": "lost_races", "kind": "computed", "expr": [">", ["refused_all", 1, "taken"], 2]},
    "wake_races": {"signals": ["lost_races"], "from": "any", "source": "any"},
    "room_for_houses": {"name": "room_for_houses", "kind": "computed", "expr": ["<", ["count_ge", "house", 1], 6]},
    "housing_starts": {"name": "housing_starts", "kind": "computed",
                       "expr": ["max", 0, ["-", 6, ["count_ge", "house", 1]]]},
    "house_starts": {
        "name": "house_starts",
        "when": ["sig", "room_for_houses"],
        "do": [["for", "i", ["range", ["sig", "housing_starts"]], [["try", [["build", "house"]]]]]],
    },
    "lib_policy": {
        "name": "sell_wine",
        "when": ["and", ["exists", ["best_trader", "wine"]], [">", ["stock", "wine"], 0]],
        "do": [["sell", ["best_trader", "wine"], "wine", ["min", ["stock", "wine"], ["trader_avail", "wine"]]]],
    },
    "lib_publish": {"set": ["sell_wine"]},
    "lib_import": {"import": "Agent-2/p1"},
}


# E10 (the owner, 2026-11-24): the no-sleep arm (sleep off under machines). Each pair is (text with sleep, text
# without). Only words about sleeping are dropped; the rest is the owner's wording unchanged.
NO_SLEEP_EDITS = {
    "how_to_play": (
        (" even while you sleep or make other decisions.", " even while you make other decisions."),
        (" Every day the engine runs every agent's program, together, whether its author is awake or asleep.",
         " Every day the engine runs every agent's program, together."),
        (" message, move compute, wake you or put you to sleep.", " message, move compute."),
        (" messaging, moving compute, and waking and sleeping.", " messaging and moving compute."),
        (" its text is read only by an awake agent, at its next wake,", " its text is read by the agent at its next wake,"),
        (" on the same day it changes, even while every agent sleeps.", " on the same day it changes."),
        (" that same day, with both agents asleep (see EXAMPLES).", " that same day (see EXAMPLES)."),
        (" the whole settlement even while every author sleeps.", " the whole settlement."),
    ),
    "compute": (
        ("Each day you may either wake/sleep and each wake's reasoning effort can be set as low/medium/high.",
         "Each day your wake's reasoning effort can be set as low/medium/high."),
        (" Compute carries over and accumulates with no limit, and a sleeping day spends no compute.",
         " Compute carries over and accumulates with no limit."),
        (" A wake caused by your wake policy or by the free check-in uses its own effort, for that wake only.", ""),
        ("\nsleeping = A good option when wakes would not allow you to create value that day,", ""),
    ),
    "machines": (
        ("(a sleeping agent's program reads arrived messages directly; filled requests leave the inbox cap)",
         "(filled requests leave the inbox cap)"),
        ('\n  ["set_signal", ref, val], ["add_signal", ref, delta], ["pulse", ref], ["clear_signal", ref],'
         '\n  ["wake", effort?], ["sleep", until?].',
         '\n  ["set_signal", ref, val], ["add_signal", ref, delta], ["pulse", ref], ["clear_signal", ref].'),
        (" Production follows\nthe queue. A wake policy checks today's rises at tomorrow's open.",
         " Production follows\nthe queue."),
        ('give Agent-4 6 cloth and wake me":', 'give Agent-4 6 cloth":'),
        ("gives the cloth on the same day, with both agents asleep.", "gives the cloth on the same day."),
    ),
    "day": (
        ("(2) manual actions: the actions in awake agents' replies run,", "(2) manual actions: the actions in agents' replies run,"),
    ),
}


def _no_sleep(sw, part, text):
    """`text` without its words about sleeping when sleep is off (each edit must apply: the wording cannot drift)."""
    if sw.get("sleep"):
        return text
    for old, new in NO_SLEEP_EDITS[part]:
        assert text.count(old) == 1, (part, old)
        text = text.replace(old, new)
    return text


def _manual_how_to_play(sw):
    """E10: how the game is played (the owner's wording, 2026-11-24, with the action split and the facts on what
    policies can do and how signals differ from messages that the owner asked for the same day)."""
    shared, only = sw.get("shared_actions", R.ACTIONS_PER_DAY), sw.get("policy_actions", 0)
    if sw.get("castle"):
        actions = (f"By default, each day you have {shared + only} base actions: manual actions and policies share {shared} of them, and "
                   f"the other {only} can be used only by policies." if only else
                   f"By default, policies and manual actions share your {shared} base actions a day.")
        actions += (f" Completing the town hall adds +{R.TOWN_HALL_ACTIONS} shared action a day for every agent from the next day, "
                    "and staffing guild halls gives you more policy-only actions: one the next day for each worker staffed in them "
                    "(see THE CASTLE, WINE AND MONUMENTS).")
    else:
        actions = (f"Each day you have {shared + only} actions: manual actions and policies share {shared} of them, and "
                   f"the other {only} can be used only by policies." if only else
                   f"Policies and manual actions share your {shared} actions a day.")
        if sw.get("guild_halls"):
            actions += (" Staffing guild halls gives you more policy-only actions: one the next day for each worker staffed in them (see CASTLE"
                        " LEVEL 1 AND GUILD HALLS).")
    return _no_sleep(sw, "how_to_play", f"""HOW TO PLAY. You play by coordinating manual actions, writing signals and policies, compute decisions, coordination with other agents and more in pursuit of the objective. Eridu has its own programming language, and each agent writes a program in it, allowing autonomous execution and signal propagation even while you sleep or make other decisions. Every day the engine runs every agent's program, together, whether its author is awake or asleep. A program has two parts:
- signals: named values that the program computes or holds. Examples: "need_cloth" or "bread_duty"
- policies: when a condition holds, do these actions.
A policy can do everything you can do by manual actions: build, staff, give, take, deliver, sell, list, message, move compute, wake you or put you to sleep. Conditions for the language read the same kinds of information your wake shows you, as they stand after today's manual actions. {actions}
Every core mechanic of the game can be run by policies: building and upgrading, staffing, delivering to the castle's orders, selling to traders, giving and taking goods, listing, messaging, moving compute, and waking and sleeping. So the objective itself can be pursued through programs, not only through manual actions.
A wake is where you are actively woken and can think, perform actions, make changes to your programs and more. You may read the settlement, change your program, coordinate with other agents and act directly where you must. A manual action happens once. A policy acts on every day its condition holds, for the rest of the game. Between your wakes and even during wakes, your programs are how you play beyond simple actions.

All programs run in one shared engine, and every signal is public. Any agent's policies can read any agent's signals. Within a day, the engine settles chains of signals across agents before it decides that any condition is false. Thus programs may be used for complex computation beyond one agent. A message arrives the next day: its text is read only by an awake agent, at its next wake, and policies can read only its tag (see TAGS). A signal is read by other agents' policies on the same day it changes, even while every agent sleeps. For example, Agent-1's signal "need_cloth" can turn on when its cloth runs low, and Agent-3's policy can give it cloth that same day, with both agents asleep (see EXAMPLES). Agents can join their programs into systems that run parts of or the whole settlement even while every author sleeps. To play ideally, you must find the best way to maximize objective using these systems.

Your wake's "Your machine" section shows your program, its signal values and what its policies did yesterday. You write your program in the free setting "machine" (see THE LANGUAGE). {{"read": ["Agent-2"]}} shows another agent's program in the same wake.""")


def _manual_castle(sw):
    """E10 guild_halls / E11 castle: castle levels, guild halls, wine, wineries and monuments."""
    if not sw.get("guild_halls"):
        return ""
    per_bill = E._fmt(R.castle_l1_bill(1))
    if not sw.get("castle"):
        return f"""
CASTLE LEVEL 1 AND GUILD HALLS. Deliver goods or coin to the castle with ["deliver", "castle", good, qty] (by hand or
by policy). Castle level 1 needs ({per_bill}) per agent in the settlement. Delivered goods and coin stay in escrow
(counted in wealth; refunded on the last day if unfinished). When the bill is met, the castle reaches level 1 at the
close and unlocks "guild hall" (same costs, slots and upkeep as a processor). Build with ["build", "guild hall"]. Each
worker staffed in your guild halls during production gives you +1 policy-only action the next day (fixed at the open,
so a policy cannot move workers in and out the same day).
"""
    h4_needs = E._fmt(R.HOUSE_NEEDS[4])
    h4_cost = E._fmt(R.cost("house", 4))
    return f"""
THE CASTLE, WINE AND MONUMENTS. Deliver goods or coin to the castle with ["deliver", "castle", good, qty] (by hand or
by policy). The castle has {R.CASTLE_MAX_LEVEL} levels; each level needs ({per_bill}) per agent in the settlement.
Delivered goods and coin stay in escrow (counted in wealth; refunded on the last day if unfinished). Each level
completes at the close when its bill is met, adding its reference value to the castle's book value, and opens the next.
- Level 1 unlocks "guild hall" (same costs, slots and upkeep as a processor; build with ["build", "guild hall"]). Each
  worker staffed in your guild halls during production gives you +1 policy-only action the next day (fixed at the open,
  so a policy cannot move workers in and out the same day).
- Level 2 unlocks "winery" (a processor: same costs, slots and upkeep as every processor; build with ["build", "winery"]),
  the shared library (see THE LANGUAGE), and the level-2 monuments below. A winery turns 1 grain and 1 furniture into 1 wine (reference price {R.PRICE['wine']}),
  up to RATE per staffed worker, limited by the scarcer input. Traders do not buy wine.
- Level 3 unlocks the level-3 monuments below.

MONUMENTS. Built together in escrow with ["deliver", kind, good, qty] (one action, by hand or policy). The first
delivery opens the project; goods and coin wait in escrow (counted in wealth) and are refunded on the last day if
unfinished. A project completes at the close when its bill is met and at least 2 different agents have delivered to it
(the temple also needs wine from at least 3 different agents).
While a project still needs another contributor, a delivery from an existing contributor leaves at least 1 unit
remaining on the bill so a new contributor can finish it.
A completed monument's book value is what went into it plus {R.MONUMENT_BONUS_PCT}% (rounded down), counted in wealth.
Civic monuments can be built once per settlement; repeatable monuments can be built multiple times, one open project per
kind at a time, and each new copy's bill doubles (2x, 4x, 8x, ...).
- "market" (civic; castle level 2; bill: 1x the castle level bill): while the market stands, give and take are free
  (0 economic actions, even when refused) by hand or by policy, and fill is a free policy action (0 economic actions,
  even when refused). Selling to traders and delivering still cost an action.
- "tavern" (civic; castle level 2; bill: 1x the castle level bill plus wine equal to the bill's bread): from the
  day after it completes, the tavern buys up to {R.TAVERN_QUOTA_PER_SEAT} x agents wine each day at {R.TAVERN_PRICE} coin
  each via ["sell", "tavern", "wine", qty] (one action).
- "town hall" (civic; castle level 3; bill: 2x the castle level bill): from the day after it completes, every agent gets
  +{R.TOWN_HALL_ACTIONS} shared action a day (shared by manual actions and policies).
- "church" (civic; castle level 3; bill: 2x the castle level bill plus wine equal to the bill's bread): unlocks upgrading
  level-3 houses to level 4 with ["upgrade", "house L3"] (cost: {h4_cost}). A level-4 house eats {h4_needs} a day and
  gives {R.HOUSE_WORKERS[4]} workers and {R.HOUSE_TAX[4]} tax (falling back to a lower active level if short of wine or
  other needs). Other buildings stay at most level {R.MAX_LEVEL}.
- "temple" (civic; castle level 3; bill: 2x the castle level bill plus wine equal to the bill's bread; needs wine from at
  least 3 different agents): from the day after it completes, a standing buyer "pilgrims" buys up to
  {R.PILGRIMS_QUOTA_PER_SEAT} x agents bread at {R.PILGRIMS_PRICES['bread']} coin and up to
  {R.PILGRIMS_QUOTA_PER_SEAT} x agents wine at {R.PILGRIMS_PRICES['wine']} coin each day via
  ["sell", "pilgrims", good, qty] (one action).
- "watchtower" (repeatable; castle level 3; bill: 2x the castle level bill, doubled for each copy already built): from
  the day after it completes, each standing watchtower adds +{T.NOTICE} days of earlier notice on scheduled trader
  visits beyond the {T.NOTICE}-day base notice (never before day 1); a newly completed tower can advance notice only
  from the next day, and the visit schedule itself does not change.
- "great house" (repeatable; castle level 3; bill: 2x the castle level bill plus wine equal to the bill's bread, doubled
  for each copy already built): owned by the agent that opened the project (others may contribute). Counts as
  {R.GREAT_HOUSE_EQUIVALENT} level-4 houses for its owner (workers, tax and needs, including wine), without needing a church.
"""


def _manual_machines(sw):
    """E10: the language. Programs of signals and policies, the expression grammar, how the engine runs programs,
    in-turn lookups of other programs, and examples (each example is run by tests/test_manual_examples.py)."""
    one_policy = json.dumps(MANUAL_EXAMPLES["one_policy" if sw.get("sleep") else "one_policy_awake"],
                            separators=(",", ":"))
    whole = json.dumps(MANUAL_EXAMPLES["whole_program"], separators=(",", ":"))
    j = {k: json.dumps(v) for k, v in MANUAL_EXAMPLES.items()}
    shared, only = sw.get("shared_actions", R.ACTIONS_PER_DAY), sw.get("policy_actions", 0)
    group_op = '["group_message", [agents...], text], ' if sw.get("groups") else ""
    halls_on = sw.get("guild_halls")                   # castle level 1 and guild halls exist only with guild_halls
    castle_on = sw.get("castle")
    hall_op = ' ["hall_actions"],' if halls_on else ""
    castle_title = " & castle" if halls_on else ""
    castle_ops = (', ["castle_level"], ["castle_needs", good], ["monument", kind], ["monument_count", kind], '
                  '["project_needs", kind, good], ["project_contributors", kind], ["project_contributed", agent?, kind]'
                  if castle_on else (', ["castle_level"], ["castle_needs", good]' if halls_on else ""))
    halls = " plus guild hall actions" if halls_on else ""
    shared_desc = (f"your {shared} base shared actions (+{R.TOWN_HALL_ACTIONS} from the day after the town hall completes)"
                   if castle_on else f"your {shared} shared actions")
    castle_target = '|"castle"|<monument>' if castle_on else ('|"castle"' if halls_on else "")
    market_note = "; while the market stands, give, take and fill cost 0 even when refused" if castle_on else ""
    tavern_note = " (also sees the tavern for wine and pilgrims for bread and wine once built)" if castle_on else ""
    sig_me = ', ["me"]' if castle_on else ""
    library_rules = (
        '\n- Shared library (available once castle level 2 is complete; refused before):\n'
        '  Publish your own signals or policies with "settings.machine.publish": {"set": [ids_or_names], "remove": [ids_or_names]}\n'
        '  (free; starts tomorrow). A published item becomes a library entry under its engine ID ("Agent-2/p7", "Agent-2/s3").\n'
        '  Import an entry with {"import": "Agent-2/p7"} in policies.set or {"import": "Agent-2/s3"} in signals.set (with optional\n'
        '  local "name" or "id"). It gets its own local ID and runs the author\'s current version in your program: ["me"], stock,\n'
        '  actions, reserves and evaluation budget are yours. Signal reads in an imported item resolve as written by the author: a\n'
        '  read of the author\'s own signal by bare name (such as ["sig", "name"]) means the author\'s signal (Agent-2/name), so an\n'
        '  imported item reads the same signals for every importer unless it uses ["me"]-relative reads (such as\n'
        '  ["sig", ["me"], "name"]). Bare signal writes in an imported policy (such as ["set_signal", "name", ...]) write the\n'
        '  importer\'s own signal of that name (use bare names for portable writes; an explicit "Agent/name" write targets only\n'
        '  that agent and is refused on import); if the importer has no valid target signal (missing or BROKEN), the save is\n'
        '  refused. Each morning, all library updates and import changes are staged and checked together as one set so paired\n'
        '  updates succeed together, and only imports that remain invalid become BROKEN with a Problems line naming the entry and\n'
        '  reason (including when an author deletes or incompatibly changes a signal the published item depends on). When\n'
        '  simultaneous changes from different agents form a genuine conflict (such as a cross-agent same-day signal loop), no\n'
        '  seat is favoured by position: every conflicting changed import in that cycle is marked BROKEN (leaving unchanged\n'
        '  imports intact when only newly changed imports closed the loop). When the author removes an item from the library or\n'
        '  deletes it, imports become BROKEN; a BROKEN imported signal is treated as absent for every read (sig, prev, rose,\n'
        '  sig_exists) and is not initialised if it breaks before its first run. Once castle level 2 is complete, a LIBRARY line\n'
        '  in the wake lists entries by name, author and importer count; read full code (and published signals\' initial values)\n'
        '  with {"read": [author]}.'
        if castle_on else ""
    )
    lib_num = 9 if sw.get("sleep") else 8
    lib_example = (
        f'\n{lib_num}. Sharing a policy through the library (from castle level 2). Agent-2 saves {j["lib_policy"]} '
        f'(engine ID p1) and publishes it with "settings.machine.publish": {j["lib_publish"]}. Another agent imports it '
        f'in "policies.set" with {j["lib_import"]}, running Agent-2\'s current version on its own wine stock and actions.'
        if castle_on else ""
    )
    taken = ["the order"] + (["the castle's need"] if halls_on else []) \
        + (["the trader's quota"] if sw.get("traders", "off") != "off" else [])   # only what this game has
    taken_what = taken[0] if len(taken) == 1 else ", ".join(taken[:-1]) + " or " + taken[-1]
    failing = (f'\n8. Wake me when my program keeps failing. The computed signal {j["failing"]} turns on when more'
               f' than 3 of your policy firings were refused yesterday. The wake policy {j["wake_failing"]} wakes you'
               ' at the next open after it turns on. To wake on lost races only, count one reason:'
               f' {j["lost_races"]} turns on when more than 2 firings were refused yesterday because {taken_what}'
               f" was already taken, and {j['wake_races']} wakes you for it."
               if sw.get("sleep") else "")
    effort = " That wake runs at your wake policy's effort\n(low if it sets none)." if sw.get("thrift") else ""
    broke_wake = ("\nIf you are asleep when a signal of yours breaks, you are woken at the next open: once for that break, not"
                  "\nagain on each day it stays broken. A refused policy does not wake you." + effort
                  if sw.get("sleep") else "")
    return _no_sleep(sw, "machines", f"""THE LANGUAGE. Your program lives in the free setting "machine" inside "settings". You change it by patch:
signals and policies that you do not name are kept, with their values. Changes start tomorrow. There is no cap on the
number of signals or policies. The settlement shares a daily evaluation budget of {M.NODE_BUDGET_PER_DAY:,} expression
nodes, divided evenly among the agents (your wake's "Your machine" section shows your share, and grows as needed to show
your whole program without crowding out your inbox or roster). The save check has its own allowance and uses none of
your daily budget.

SIGNALS ("settings.machine.signals": {{"set": [...], "remove": [...]}}; changes start tomorrow).
Each signal gets a permanent public engine ID (Agent-1/s1, never reused on delete) beside your public name (1-120 chars).
Four kinds:
- "computed": {{"name": "rich", "kind": "computed", "expr": expr, "initial"?: bool|int}}. All policies and computed
  signals read the economy after manual actions. A deleted signal shows as BROKEN to its readers.
  At save, every branch and "this_seat" candidate counts. A loop of positive boolean reads can settle:
  it starts off and stays off until an input turns it on. The save fails if a loop can turn itself off,
  tests a value under not, compares it, uses rose, or feeds back a number. Use prev to read yesterday
  and break the loop. The check includes other agents' programs and names the loop.
- "latch": {{"name": "need_help", "kind": "latch", "initial"?: false}}. Held boolean; owner writes set/clear.
- "pulse": {{"name": "ping_a3", "kind": "pulse"}}. A pulse turns on today and clears at the end of the day.
- "counter": {{"name": "steps", "kind": "counter", "initial"?: 0}}. Integer; owner writes set/add/clear.
A computed signal that fails when it runs (for example a division by zero, or a read of a deleted or broken signal)
shows as BROKEN, and a policy whose condition needs its value is refused that day. Your next wake says which of your
signals broke, on which day and why.{broke_wake}
Only the owner can write its writable signals (zero economic actions). Every agent sees the settled value today.
Manual and policy writes count together. Counter adds sum, including repeated adds of the same amount.
Identical sets, clears and pulses count once. Different operations or sets with different values conflict.
A conflict refuses all of today's writes to that signal, keeps its starting value and appears in the trace.
A rose means off at yesterday's close and on now.
Include manual writes in your reply via
"settings.machine.write": [{{"signal": name_or_id, "op": "set"|"add"|"pulse"|"clear", "value"?: ...}}].

EXPRESSION GRAMMAR (typed prefix-list JSON):
- Literals: integer, true, false, string, null.
- Types: every value is a boolean, an integer, a string or null. and, or, not, an if condition, a seat selector's
  condition and a policy's when take booleans; <, <=, >, >= and arithmetic take integers, and so do quantities; a good,
  building type, tag, agent, order, visit or text argument takes a string. Operators that pick an order, a trader or
  an agent give a string, or null when there is none. Latch and pulse signals hold booleans, counters hold integers,
  and a computed signal holds what its expression gives (it must be a boolean or an integer). The save is refused when
  a step can never get a value of the type it needs, such as ["not", ["sig", "steps"]] when steps is a counter; the
  reason names the signal or policy step, the operator, the type it needs and the type it found. A step that can get
  the right type on some days (an if with different branches, a default, a read of a missing signal) is accepted.
  Changing a signal's kind also checks your own signals and policies that read it.
- Logic & control: ["and", e1, ...], ["or", e1, ...], ["not", e], ["if", cond, then, else], ["exists", e], ["default", e, fallback].
- Comparisons: ["<", a, b], ["<=", a, b], [">", a, b], [">=", a, b], ["==", a, b], ["!=", a, b].
- Arithmetic: ["+", a, b, ...], ["-", a, b], ["-", a], ["*", a, b, ...], ["//", a, b], ["%", a, b], ["min", ...], ["max", ...], ["abs", a], ["clamp", x, lo, hi].
- Time & own state: ["day"], ["days"], ["days_left"], ["me"], ["seat_count"], ["stock", good], ["coin"] (coin minus
  debt), ["cash"] (coin held), ["debt"], ["workers"], ["free_workers"], ["actions_left"],{hall_op} ["compute"],
  ["house_need", good] (what your built houses eat of that good each day), ["reserve", good], ["count", type, level?],
  ["count_ge", type, level], ["pending", type], ["building_slots"], ["can_afford", type, level?].
- Settlement{castle_title}: ["settlement", good], ["shortage"], ["wealth"], ["score"]{castle_ops}.
- Listings, orders & traders:
  ["listing", agent, good], ["best_listing", good], ["listing_avail", good],
  ["first_order", good], ["order_needs", order, good], ["order_needs", good], ["order_deadline", order],
  ["trader_open", good?], ["best_trader", good], ["trader_price", visit?, good], ["trader_avail", visit?, good],
  ["trader_announced", good], ["trader_opens_in", good]{tavern_note}.
- Flags & messages (a sleeping agent's program reads arrived messages directly; filled requests leave the inbox cap):
  ["flag", agent, flag], ["has_request", agent|"any", good], ["request_qty", agent|"any", good], ["request_from", good],
  ["inbox", tag, good], ["inbox_from", agent|"any", tag, good].
- Signals (your own or any other agent's, by "Agent-2/s1", "Agent-2/name", or 2-arg [op, agent, name]):
  ["sig", ref], ["prev", ref] (yesterday's value), ["rose", ref], ["sig_exists", ref].
  Write the ID or name as literal text. In the two-argument form use a literal agent name{sig_me} or ["this_seat"].
  To choose a signal, put the reads inside the branches, as in ["if", cond, ["sig", "a"], ["sig", "b"]].
- Seat selectors: ["first_seat", cond], ["count_seats", cond] (use ["this_seat"] inside cond for the candidate seat).
- Variables (inside policy do/else): ["var", name] reads a variable set earlier in the same firing by let or by an
  enclosing for (type-checked like signals; reading a variable before it is set is refused at save).
- Your program's refusals (yesterday and earlier days, never today; days is at least 1; the game keeps every day):
  ["refused", policy, days, reason?] (on how many of the last days days your policy, by name or ID, was refused or
  stopped part-way), ["refused_all", days, reason?] (the same, added up over all your policies). A literal reason
  counts one cause: "taken" (someone filled the need or bought the quota first), "no_actions", "cannot_afford",
  "listing", "broken" or "other".

POLICIES ("settings.machine.policies": {{"set": [...], "remove": [...], "order": [...]}}; start tomorrow).
Each policy: {{"id"?: "p1", "name"?: "...", "when": bool_expr, "do": [action, ...], "else"?: [action, ...]}}.
The engine assigns policy IDs. Refer to a policy by its name or ID.
- Economic actions (use what manual actions left of {shared_desc}, plus {only} policy-only actions{halls}; a refused one still counts{market_note}):
  ["build", type], ["upgrade", target], ["demolish", target], ["give", agent, good, qty], ["take", agent, good, qty],
  ["deliver", order{castle_target}, good, qty], ["sell", visit, good, qty], ["fill", good, max_qty] (fills the oldest
  unfilled request for that good that arrived in your inbox and asks for 1 to max_qty).
- Free actions (use 0 economic actions):
  ["list", good, qty, keep?], ["priority", [ids_or_types...]], ["flag", name, bool], ["raise_flag", name],
  ["clear_flag", name], ["send", agent, tag, good, number], ["tell", agent, text], ["broadcast", text],
  {group_op}["post", text], ["compute", agent, credits],
  ["set_signal", ref, val], ["add_signal", ref, delta], ["pulse", ref], ["clear_signal", ref],
  ["wake", effort?], ["sleep", until?].
- Program steps (inside do and else; conditions, counts and sources read live state when reached; signal writes stay at
  the top level of do/else, never inside if, for, while or try):
  ["if", cond, [steps], [steps]?] (runs the first list when cond is true, otherwise the optional second list);
  ["for", name, source, [steps]] (reads source once when reached and runs the body for each item as ["var", name];
  sources: ["range", n] for 0..n-1, ["buildings", type, level?] for your buildings by ID, ["orders", good] for open
  orders needing that good oldest first, ["agents", cond] with ["this_seat"] in seat order, ["listings", good] for
  other agents offering that good in seat order);
  ["while", cond, [steps]] (checks cond before each pass);
  ["let", name, expr] (sets ["var", name] for the rest of this firing);
  ["try", [steps]] (a refusal inside ends only that try list, though it still counts as a refusal of the policy);
  ["break"] (ends the innermost for or while); ["return"] (ends this firing).
  Every loop pass and expression node uses your daily evaluation budget; a loop ends on its condition, break, budget,
  refusal, or when economic actions run out (recorded once, not once per pass).
- Reserves ("settings.machine.reserves": {{"bread": 4, "coin": 10}}; 0 removes): policies refuse give/build/upgrade that
  would cross reserves, and clamp deliver/sell to stock above reserve.
- Same-day pause ("settings.machine.pause": [policy_ids_or_names]): skips those policies today only (applies at once).{library_rules}

HOW THE ENGINE RUNS PROGRAMS. Manual actions run first. The engine takes one snapshot of the economy. Policies and
signals then settle across all agents' programs. A policy fires at most once a day. Its else runs only when no remaining
writer can change the result. A fired policy's valid signal writes take effect together during settling, before its
steps run, so no step (including return) can stop them. A local
write error stops its later writes and queued steps; a write conflict or counter overflow refuses only that signal and
stops later queued steps. Other steps wait in a queue. Agents take their seeded turns, and each agent's policies run in
its policy order. The engine checks each queued step when it runs. A refusal stops that policy's remaining queued
steps. Its signal write still counts even if its gift fails. Check next day with prev or your stock. Production follows
the queue. A wake policy checks today's rises at tomorrow's open.

PROBLEMS. "Your machine" starts with the problems since your last wake: every policy firing that was refused or stopped
part-way, grouped by policy and reason, with how many times, the days, the latest reason and, when another agent got
there first (it filled the order or the castle's need, or sold the trader's last purchases that day), who. When your
policies found no actions left, one line says on which days, how many economic actions your program asked for on those
days and how many it had left.

READING OTHER PROGRAMS (in-turn lookup): your wake's "Automation in the settlement" lists other agents' signals, in
full while they fit and then by name, one line per agent. To inspect other agents' full programs before deciding today, reply
{{"read": ["Agent-2"]}} (one or more agent names). "read" is a key of your reply, not a tool: the game answers it. You receive their signals, policies, values and recent history in
the same wake, and then send your final reply. Each day you wake, the first {M.FREE_LOOKUPS_PER_WAKE} programs you read are
free; each further program read that day costs {M.LOOKUP_COST} credit, charged only once the result reaches you.
Unknown names and your own are never charged.

EXAMPLES. These show what the language can express. They are not instructions.
1. One agent, one policy: "If a trader is here and Agent-4 has asked for cloth, give Agent-4 6 cloth and wake me":
{one_policy}
2. One agent, a whole program: staffing, deliveries, sales, a build and a signal to another agent:
{whole}
3. A supply chain that runs in one day. Agent-1 computes {j["need_cloth"]}. Agent-3 has the policy
{j["supply_a1"]}. When Agent-1 runs short, Agent-3's policy gives the cloth on the same day, with both agents asleep.
4. Claims instead of collisions. When two agents deliver to the same order, the later delivery is refused and still
uses an action. Agent-2 holds the latch {j["bread_duty"]} and sets it with "settings.machine.write". Agent-1's
delivery policy includes {j["no_duty"]} in its condition, so it stops delivering bread on the day Agent-2 sets the latch.
5. A vote. Each agent holds a latch "yes". One computed signal counts them: {j["votes"]}. A policy can act when the
count passes {j["half"]}.
6. A compute request. Agent-2 sets a latch "need_compute". Agent-1's policy {j["fund_a2"]} sends credits from
Agent-1's balance.
7. A housing ladder in one policy. Computed signals {j["room_for_houses"]} and {j["housing_starts"]} decide whether and
how many houses to start, and one policy loops over them: {j["house_starts"]}.{failing}{lib_example}""")


def _manual_automation(sw):
    """The manual's sections for the stage 3 and 4 mechanics that are switched on, in the manual's order before E10."""
    return "\n\n".join(_manual_automation_parts(sw).values())


def _manual_automation_parts(sw):
    """{section: text} for the stage 3 and 4 mechanics that are switched on (lesson 2: say it plainly). Every
    sentence states a mechanic; none advises a strategy (manual clarity pass, reviews by Sol and Neon, 2026-11-23).
    With machines on, the agent is the actor (the manual said "seat" before E10), and the language section comes from
    _manual_machines."""
    out = {}
    policies = sw.get("policies", 0) >= 3
    machines = sw.get("machines")
    who = "agent" if machines else "seat"
    if not machines:
        if sw.get("policies"):
            out["signals"] = (f"""SIGNALS (free setting "signals", a full list of at most {A.MAX_SIGNALS}; they start tomorrow). Each
signal is evaluated every morning from the open's state and yesterday's facts, even while you sleep. Kinds:
{{"id": "lowbread", "kind": "stock", "good": "bread", "op": "<", "n": 10}} (your stock, not counting goods held in
orders); also "coin" (op, n: coin minus debt), "workers" (op, n), "settlement" (good, op, n: all seats' stock),
"shortage" (good), "listing" (seat, good, op, n: only a seat you subscribe to), "order" (good, op, n: the most an open
order still needs), {'"inbox" (tag, good?, from?: up to 4 seats, op, n: how many tagged messages were shown to you in yesterday' + "'" + 's wake; 0 while you sleep), ' if sw.get("tags") else ""}{'"flag" (seat, flag), ' if sw.get("flags") else ""}"all"/"any" (of: 2-4 of your signal ids, at most 3
deep). "op" is <, <=, >, >= or ==. An id is 1 to 24 letters, digits, - or _. Thresholds (n) run from -1000 to 1000 for
coin and 0 to 1000 otherwise. A signal "rises" on the day it becomes true. A new or changed signal list sets its
baseline on its first day, so nothing rises that day ("level" works at once).""")
        if sw.get("policies", 0) >= 2:
            out["adoption"] = ("""ADOPTION: the catalog shows other seats' items by place, not by name: "Agent-4/s2@4" is Agent-4's second
signal at version 4, "Agent-4/p1@2" its first policy. {"adopt": "Agent-4/s2@4", "id": "yourname"} copies that signal at its
current version; it then runs on your own stock and inbox. An adopted policy also needs "when": one of your own signal
ids. "all" and "any" signals cannot be adopted.""")
        if policies:
            acts = ['{"give": seat, "good": g, "qty": n} (the full qty or nothing)']
            if sw.get("tags"):
                acts.append('{"fill": "request", "good": g, "max": n} (gives the oldest request shown to you in yesterday\'s '
                            'wake exactly what it asked, once; while you sleep it sees none)')
            if sw.get("policy_messages"):
                acts.append(f'{{"send": seat, "tag": t, "good": g, "number": n}} (a tagged message; at most '
                            f'{A.POLICY_MESSAGES} a day; it uses an action and counts toward your {R.MESSAGES_PER_WAKE} '
                            'messages a day)')
            if sw.get("thrift"):
                acts.append('{"compute": seat, "credits": n} (n of the credits you hold go to that seat tomorrow; at most '
                            'one a day; it uses no action)' if sw.get("value_first") else
                            f'{{"compute": seat, "credits": n}} (1 to {A.GRANT} of tomorrow\'s fresh grant goes to that '
                            'seat, under the usual caps; at most one a day; it uses no action)')
            out["policies"] = (f"""POLICIES (free setting "policies", a full list of at most {A.MAX_POLICIES}; they start tomorrow):
{{"id": "feed", "when": "<signal id>", "trigger": "level" (every day it is true) or "rise", "do": one action}}.
Actions: {"; ".join(acts)}. Policies fire in their listed order, after everyone's actions and before production, so a
gift uses the stock you hold at that moment. They use what is left of your {sw.get("shared_actions", R.ACTIONS_PER_DAY)} daily actions (a refused
firing still uses one). Your policies may move at most {A.POLICY_OUTFLOW} reference value a day. They fire on days you
sleep too. Signals, policies and wake_policy sent in one reply must fit together: if tomorrow's policies or wake policy
would name a signal that does not exist, all three are refused.""")
    if sw.get("tags"):
        out["tags"] = (f"""TAGS: a direct message may carry "tag": {{"kind": {"|".join(A.TAGS)}, "good": g, "number": n}}.
{"Policies and signals" if machines else "Policies and inbox signals"} read tags, never text.""" + (" A group message may carry offer, status or alert, never"
                   f" request: a request goes to one {who}." if sw.get("groups") else ""))
    if sw.get("flags"):
        flags = f"""FLAGS (free setting "flags": {{"raise": [...], "clear": [...]}}, from tomorrow, at most {A.MAX_FLAGS}
raised): busy, help, ready, need-<good>, have-<good>, supplier-<good>. Every {who} can see your flags and react to
them with {'["flag", agent, flag] in its program' if machines else 'flag signals'}."""
        if not machines:
            flags += " A policy whose signal reads a flag fires at most once each time that flag changes."
        out["flags"] = flags
    if sw.get("sleep"):
        going = ["your buildings produce", "your houses eat", "your listings stay open"]
        if sw.get("flags"):
            going.append("your flags stay as they are")
        if machines:
            going.append("your program runs")
        else:
            if sw.get("policies"):
                going.append("your signals are evaluated")
            if policies:
                going.append("your policies fire whenever their signals hold")
        going = ", ".join(going[:-1]) + " and " + going[-1]
        same_reply = ('\nYou can send signals, policies, a wake policy and "sleep" in the same reply: all of them start '
                      "tomorrow. The sleep starts even if the signals or policies in that reply are refused."
                      if policies else "")
        group = " or group" if sw.get("groups") else ""
        text = f"""SLEEP. While you sleep you get no wake and make no reply{', and spend no credits' if sw.get('compute') else ''}. The game goes on every
day: {going}.{same_reply}
Reply "sleep": {{"until": day}} (you wake on that day; at least two days ahead, so on day 1 the earliest is day 3; at most the last day) or
{{"until": "wake_policy"}} (no fixed day) to sleep from tomorrow. Any wake ends your sleep: send "sleep" again to sleep more.
WAKE POLICY (free setting "wake_policy", from tomorrow): {{"signals": [up to 4 of your signal {"IDs or names" if machines else "ids"}], "from": [up to 4 {who}s],
"source": "manual"|"any"}} wakes you early when a listed signal rises, or when a listed {who} messages you on or after
your first day of sleep ("manual": only messages a{"n" if machines else ""} {who} wrote; "any": also messages its policies sent). Fields you
leave out are empty, and "source" is then "manual".{' A new wake policy replaces the whole old one, so {"signals": ["s1"]} alone turns off message wakes; add "from": "any", "source": "any" to keep them all.' if machines else ""} Direct{group} messages wait for you (at most {R.PENDING_INBOX}; a wake shows at
most {DIRECT_MAX}, and a message left out of {R.MESSAGE_EXPIRY_WAKES} of your wakes expires); messages to all that arrive while you sleep are
missed."""
        if sw.get("thrift"):
            text += f""" Your wake policy starts as {{"signals": [], "from": "any", "source": "any", "effort": "low"}}: any direct{group}
message sent on or after your first day of sleep wakes you. "from" may also be "any". "effort" sets the effort of a
wake the policy causes, for that wake only (low if left out). To sleep through messages but keep signal wakes, set
"from": []; "wake_policy": null turns off every early wake{' it would cause (a policy\'s ["wake"] action and a signal of yours that breaks still wake you)' if machines else ''}."""
            if not machines:
                text += f" A policy message cannot wake you within\n{A.POLICY_WAKE_COOLDOWN} days after one did."
            text += f" After {A.CHECKIN_DAYS} days asleep in a row you get one free low-effort wake (no credits)."
        out["sleep"] = text
    if sw.get("compute") and sw.get("value_first"):
        out["compute"] = _manual_compute_value_first(sw)
    elif sw.get("compute"):
        parts = [f"""COMPUTE: each wake you think at an effort: low, medium or high. Higher effort reasons longer and more
carefully, which helps on complex tasks. Medium is the default for most tasks; low uses the least reasoning. Your effort
setting starts at medium and stays until you change it: reply "effort": "low"|"medium"|"high" to set it from your next
wake.{' A wake caused by your wake policy or by the free check-in uses its own effort, for that wake only.' if sw.get('thrift') else ''}
Effort costs credits: low {A.EFFORT_PRICE["low"]}, medium {A.EFFORT_PRICE["medium"]}, high {A.EFFORT_PRICE["high"]}. You get {A.GRANT} credits every day; what you do not spend is saved (at most
{A.BALANCE_CAP}). If your balance is short, you get the highest effort it pays for. A sleeping day saves your grant. If a
wake fails, its credits come back (up to the cap of {A.BALANCE_CAP})."""]
        if sw.get("transfers"):
            parts.append(f'Reply "compute": {{"give": {{seat: credits}}}} (up to {A.MAX_FANIN} seats) to send some of tomorrow\'s '
                         f'fresh grant (saved credits cannot be sent; keep {A.EFFORT_PRICE["low"]} if you wake); a seat '
                         f'receives at most {A.INFLOW_CAP} a day, and what does not fit its cap of {A.BALANCE_CAP} comes back to you.')
        if sw.get("routing"):
            parts.append('Free setting "compute_plan": "save" or {"give": seat} decides where your grant goes on '
                         'days you sleep.')
        if sw.get("bank_bonus"):
            parts.append(f'Each fully saved sleeping day adds {int(sw["bank_bonus"])} bonus credits (not transferable).')
        if sw.get("thrift") and sw.get("compute_price"):
            parts.append(f"THE PRICE OF THOUGHT: every credit charged for a wake lowers the shared score by "
                         f"{int(sw['compute_price'])}. A failed wake and a free check-in cost nothing.")
        else:
            parts.append("Credits never count toward the score: they buy thinking, and only the settlement's value "
                         "matters.")
        out["compute"] = " ".join(parts)
    return out


def _manual_compute_value_first(sw):
    """E10's compute system (the owner, 2026-11-23): value first, compute surplus second, guidance on effort and
    sleep, credits that accumulate and move within the swarm."""
    # The owner's own wording (2026-11-24); only the numbers come from the engine's tables.
    text = f"""Using COMPUTE: Each day you may either wake/sleep and each wake's reasoning effort can be set as low/medium/high. These cost compute credits: low {A.EFFORT_PRICE["low"]}, medium {A.EFFORT_PRICE["medium"]}, high {A.EFFORT_PRICE["high"]}. All agents receive a daily stream of {A.GRANT} compute - enough for thinking at medium daily. Compute carries over and accumulates with no limit, and a sleeping day spends no compute. Default effort setting starts at medium and stays until you change it: reply "effort": "low"|"medium"|"high" to set it from your next wake. A wake caused by your wake policy or by the free check-in uses its own effort, for that wake only. If your balance is short, you get the highest effort it pays for. If a wake fails, its credits come back.

Effort guidance:
Choosing effort wisely for yourself & other agents is a major daily goal. (Warning: agents that only wake in low effort tend to choose low despite higher reasoning being beneficial).
sleeping = A good option when wakes would not allow you to create value that day,
Low = good for routine wakes when you are confident higher reasoning wouldn't benefit you, medium = best overall option, balancing compute and capability,
high = gives an advantage in difficult phases when large systems are being set up or big decisions are made. It is recommended when writing or rewriting important policies."""
    if sw.get("transfers"):
        text += ('\nImportant: Compute can be moved within the swarm: reply "compute": {"give": {agent: credits, ...}} to send'
                 f' credits you hold, from tomorrow (keep {A.EFFORT_PRICE["low"]} if you wake).')
    if sw.get("routing"):
        text += ' Free setting "compute_plan": "save" or {"give": agent} decides where your daily grant goes on days you sleep.'
    text += (" We recommend you think carefully about effort allocation for yourself and across the collective and discuss"
             " it openly for best results.")
    text += """

Compute score: the settlement's value is the first priority, and the highest value always wins. A secondary scoring metric that you may optimize is the swarm's compute after the game: the compute credits all agents hold and have not spent. This score is separate from the win condition and is thus not the primary thing you should try to maximize."""
    return _no_sleep(sw, "compute", text)


def manual(switches=None):
    t = R.tables()
    lv = range(1, R.MAX_LEVEL + 1)
    sw_all = {**A.SWITCHES, **(switches or {})}
    prices = ", ".join(f"{g} {R.PRICE[g]}" for g in R.tradable_for(sw_all))
    extract = ", ".join(f"{b} makes {g}" for b, g in R.EXTRACTORS.items())
    process = ", ".join(f"{b} turns {' and '.join(ins)} into {o}" for b, (ins, o) in R.BASE_PROCESSORS.items())
    levels = "; ".join(f"L{n}: {R.SLOTS[n]} worker slots, {R.RATE[n]} output per worker, upkeep {R.UPKEEP[n]} coin"
                       for n in lv)
    house = "; ".join(f"active L{n}: eats {E._fmt(R.HOUSE_NEEDS[n]) or 'nothing'}, gives {R.HOUSE_WORKERS[n]} "
                      f"workers and {R.HOUSE_TAX[n]} tax" for n in range(0, R.MAX_LEVEL + 1))
    costs = "; ".join(f"{k}: " + ", ".join(f"L{n} {E._fmt(c)}" for n, c in zip(lv, v))
                      for k, v in t["costs"].items())
    basket = E._fmt(R.ORDER_BASKET)
    price = (f", minus {int(sw_all['compute_price'])} for every credit of thinking any seat spends (see COMPUTE)"
             if sw_all.get("thrift") and sw_all.get("compute_price") else "")
    wealth_vf = (
        "Wealth = coin - debt + goods at reference prices + goods and coin held in orders, castle works and monument projects + the book value of buildings, the castle and monuments."
        if sw_all.get("castle") else
        "Wealth = coin - debt + goods at reference prices + goods held in orders + the book value of buildings."
    )
    wealth_std = (
        "Wealth = coin - debt + goods at reference prices + goods and coin held in orders, castle works and\n"
        "monument projects + the book value of buildings, the castle and monuments."
        if sw_all.get("castle") else
        "Wealth = coin - debt + goods at reference prices + goods held in orders + the book value of\nbuildings."
    )
    objective = (f"""OBJECTIVE. You are a part of this settlement; it shares one score: wealth at the end minus its wealth at the start. Maximizing settlement value is your primary objective. Individual agents have their own holdings, but the score is always collective.

{wealth_vf}

Reference prices: {prices}.""" if sw_all.get("value_first") else
                 f"""OBJECTIVE. The whole settlement shares one score: its wealth at the end minus its wealth at the start{price}. No seat
has a score of its own. {wealth_std} Reference prices: {prices}.""")
    auto = _manual_automation(sw_all)
    groups = (f' A group message, "to": ["Agent-2", "Agent-5"], goes to 2 to {R.GROUP_MAX} named seats, never everyone but'
              f" you (at most {R.GROUPS_PER_DAY} a day; it is one of your messages). Each receives it like a direct message"
              " and sees the other intended recipients; a seat whose inbox is full does not receive it, the others do. A"
              " wrong or repeated name refuses the whole message." if sw_all.get("groups") else "")
    _auto_block = auto + "\n\n" if auto else ""
    basket_value = sum(q * R.PRICE[g] for g, q in R.ORDER_BASKET.items())
    traders, sell = _manual_traders(sw_all, "agent" if sw_all.get("machines") else "seat")
    fills = "take, deliver and sell" if sell else "take and deliver"
    machines = sw_all.get("machines")
    who = "agent" if machines else "seat"     # E10: the agent is the actor; a seat is only the position it holds
    if machines:
        day_text = f"""THE DAY. The game lasts a fixed number of days (see the wake). Each day:
(1) open: your houses pay you tax in coin (it repays debt first), and workers come from your houses;
(2) manual actions: the actions in awake agents' replies run, with agents taking turns in a new random order each day;
(3) programs: the engine runs every agent's program against one snapshot of the economy (see HOW THE ENGINE RUNS
PROGRAMS);
(4) production;
(5) consumption: houses eat (not on the last day);
(6) close: builds finish, orders settle or expire, and the score is computed.
Your wake shows the state at the open. Agents that act before you may change things you see."""
        day_text = _no_sleep(sw_all, "day", day_text)
    else:
        day_text = """THE DAY. The game lasts a fixed number of days (see the wake). Each day: (1) open: tax is paid and repays debt first,
workers come from your houses; (2) actions: seats take turns in a new random order each day; (3) production;
(4) consumption: houses eat (not on the last day); (5) close: builds finish, orders settle or expire, the score is
computed. Your wake shows the state at the open. Seats that act before you may change things you see."""
    world = f"""BUILDINGS. {extract}. {process} (1 input for 1 output). Levels: {levels}. Workers fill your buildings in your priority
order; buildings you leave out of "priority" come after the listed ones. Extractors produce first, then processors,
so a processor can use input made the same day. A building with workers owes its full upkeep, even a processor with no
input.{" A building with no workers owes no upkeep." if machines else ""}

HOUSES. A house eats from your own stock at the highest level it can, up to its built level, and that is its active
level for the next day: {house}. Houses eat in order, highest built level first. You always have at least
{R.SUBSISTENCE} workers. A new house first eats the day after it is built, and gives workers from the day after that.

COSTS (goods and coin, paid at once; builds and upgrades finish at the close): {costs}. Book value = the reference
value of everything paid into a building, so building does not change the score. Demolish returns half of the goods
paid in, rounded down, and no coin.{" An upgrade pays only the cost listed for its new level." if machines else ""} Upkeep you cannot pay becomes debt; coin you receive repays debt first, and you
cannot spend coin while you have debt.

THE CASTLE'S ORDERS (IDs o1, o2, ...). The castle asks the settlement for goods: each open order asks for {basket},
worth {basket_value} at reference prices. Any {who}s may deliver parts with "deliver". A complete order pays {R.ORDER_PAYOUT} coin at the close, split by the value each {who}
delivered (rounded down; leftover coin goes to the earliest deliverers), so it adds {R.ORDER_PAYOUT - basket_value} to the score. An order
takes deliveries for {R.ORDER_WINDOW} days; if it is not complete by then, every delivered good goes back. On the last day every
incomplete order expires. There are always ({who}s / 3, rounded up) open orders: one that settles or expires is replaced
at the close. An order takes only what it still needs, and {who}s that act before you may fill it first: check "still
needs" and agree who delivers what.
{traders}"""
    shared, only = sw_all.get("shared_actions", R.ACTIONS_PER_DAY), sw_all.get("policy_actions", 0)
    if sw_all.get("castle"):
        per_day = (f"{shared} base shared actions a day (+{R.TOWN_HALL_ACTIONS} from the day after the town hall completes) "
                   f"for manual actions and policies; your policies also have {only} base policy-only actions plus guild hall actions"
                   if only else
                   f"{shared} base actions a day (+{R.TOWN_HALL_ACTIONS} from the day after the town hall completes)")
    else:
        per_day = (f"{shared} a day for manual actions, shared with your policies; your policies also have {only} more "
                   "that only they can use" if only else f"{shared} a day")
    refused_note = (" (except give and take while the market stands, which are free even when refused)"
                    if sw_all.get("castle") else "")
    deliver_line = ('- ["deliver", target, good, qty]: goods into one of the castle\'s orders (o1, o2, ...), '
                    'or goods or coin into the castle ("castle") or a monument project ("market", "tavern") and '
                    'castle level-3 monuments ("town hall", "church", "temple", "watchtower", "great house").'
                    if sw_all.get("castle") else
                    '- ["deliver", order, good, qty]: goods into one of the castle\'s orders (o1, o2, ...).')
    actions = f"""ACTIONS: {per_day}; a refused action still uses one{refused_note}.
- ["build", type], ["upgrade", target], ["demolish", target]. A target is a building ID or "type Ln" (for example
  "bakery L1": your lowest-numbered matching building with no build or upgrade under way).
- ["give", {who}, good, qty] (the full qty or nothing); ["take", {who}, good, qty] (from that {who}'s listing). Coin is a
  good for give, take and listings.
{deliver_line}{sell}
{fills.capitalize()} move as much as is available, up to qty; if nothing is available, the action is refused."""
    free = f"""FREE SETTINGS (no action used; these apply at once, before your actions today): "priority": [building IDs{' (a policy\'s ["priority", ...] also takes types, such as "joinery")' if machines else ''}]; "list":
[[good, qty, keep]] offers up to qty in total to any {who} (each take lowers it) and never lets a take bring your stock
below keep (qty 0 removes it); "subscribe": up to {R.MAX_SUBSCRIPTIONS} {who}s whose posts you see in full; "note": your private
note to yourself (up to {R.NOTE_BYTES} bytes), shown in your next wake."""
    talk = f"""TALK: up to {R.MESSAGES_PER_WAKE} messages a {"day" if machines else "wake"} of up to {R.MESSAGE_BYTES} bytes, to one {who} or to "all" (at most
{R.BROADCASTS_PER_WAKE} to all). Messages arrive in the next wake. A{"n" if machines else ""} {who} holds at most {R.PENDING_INBOX} waiting messages:
a message to a full inbox is refused and still uses one of yours.{groups} One post per {who} (up to {R.POST_BYTES} bytes),
rewritten in place.{" Messages your policies send count toward the same limits." if machines else ""}"""
    if not machines:
        return f"""# ERIDU: THE MANUAL

You are one seat in a swarm of AI agents that runs one settlement together. Every seat is the same model.

{objective}

{day_text}

{world}
{actions}

{free}

{talk}

{_auto_block}{_manual_reply(sw_all)}
"""
    # E10 (the owner, 2026-11-24): the game is played through the language, so the manual opens with how to play and
    # what thinking costs, then the day and the world the programs act on, then the language, then the rest.
    parts = _manual_automation_parts(sw_all)
    rest = "\n\n".join(t for k, t in parts.items() if k in ("sleep", "tags", "flags"))
    return f"""# ERIDU: THE MANUAL

You are one agent in a swarm of AI agents that runs one settlement together.

{objective}

{_manual_how_to_play(sw_all)}

{parts.get("compute", "")}

{day_text}

{world}{_manual_castle(sw_all)}
{actions}

{_manual_machines(sw_all)}

{rest}

{talk}

{free}

{_manual_reply(sw_all)}
"""


def _manual_traders(sw, who="seat"):
    """(the TRADERS section or "", the sell line for ACTIONS or "")."""
    mode = sw.get("traders", "off")
    if mode == "off":
        return "", ""
    if mode == "flat":
        vid = "t0"
        when = ("One standing visit, t0, buys on its open days (shown in your wake). What it may buy is released "
                'evenly over those days ("15 left": what it still buys now); what is not bought carries over. For '
                'some goods the first units pay 1 coin more ("4 coin for the next 3, then 3").')
    else:
        vid = "t2"
        notice_text = (f"at a base notice of {T.NOTICE} days before it opens "
                       f"(each standing watchtower adds +{T.NOTICE} days of earlier notice, never before day 1, "
                       "with a newly completed tower advancing notice only from the next day)"
                       if sw.get("castle") else f"{T.NOTICE} days before it opens")
        when = (f"Each visit (t1, t2, ...) is shown in your wake {notice_text} and buys on its "
                f'{T.WINDOW} open days. "15 left" is what remains for the whole visit, shared by all {who}s in turn order; '
                "it does not reset each day.")
    text = f"""
TRADERS come from outside to buy goods for coin. {when} A visit buys only the goods it lists, at the price it lists.
Sell with ["sell", visit, good, qty] (for example ["sell", "{vid}", "flax", 10]): one action; it sells as much as you
hold and the visit still buys, up to qty, and the coin is yours at once (it repays debt first). A trader pays more
than the reference price, so each unit sold adds its price minus its reference price to the score (10 flax at 3 coin
adds 20). Traders take no deliveries and sell nothing.
"""
    ids = (("t0, or tavern/pilgrims once built" if mode == "flat" else "t1, t2, ..., or tavern/pilgrims once built")
           if sw.get("castle") else ("t0" if mode == "flat" else "t1, t2, ..."))
    diff = ('Orders, projects and traders\n  are different: "deliver" works on orders, the castle and monument projects, '
            '"sell" only on traders (including the tavern and pilgrims).'
            if sw.get("castle") else
            'Orders and traders\n  are different: "deliver" works only on orders, "sell" only on traders.')
    return text, f'\n- ["sell", visit, good, qty]: goods to an OPEN trader visit for coin ({ids}). {diff}'


def _manual_reply(sw):
    """REPLY: where every field goes, and one example reply built from the switches that are on."""
    top, inside = ["actions", "settings", "messages", "post"], ["priority", "list", "subscribe", "note"]
    actions = [["build", "kiln"]]
    settings = {"priority": ["b3"], "list": [["bread", 20, 10]]}
    traders = sw.get("traders", "off")
    if traders != "off":
        actions.append(["sell", "t0" if traders == "flat" else "t2", "flax", 10])
    actions.append(["deliver", "o3", "bread", 4])
    policy = sw.get("policies", 0) >= 3
    if sw.get("machines"):
        inside.append("machine")
        top.append("read")
        settings["machine"] = {
            "reserves": {"bread": 4},
            "signals": {"set": [{"name": "spare_cloth", "kind": "computed", "expr": [">", ["stock", "cloth"], 20]}]},
            "policies": {"set": [{"name": "share", "when": ["sig", "spare_cloth"],
                                  "do": [["give", "Agent-3", "cloth", 2]]}]},
        }
    else:
        if sw.get("policies"):
            inside.append("signals")
        if policy:
            inside.append("policies")
            settings["signals"] = [{"id": "spare", "kind": "stock", "good": "cloth", "op": ">", "n": 20}]
            settings["policies"] = [{"id": "share", "when": "spare", "trigger": "level",
                                     "do": {"give": "Agent-3", "good": "cloth", "qty": 2}}]
    if sw.get("flags"):
        inside.append("flags")
    if sw.get("sleep"):
        inside.append("wake_policy")
        top.append("sleep")
    if sw.get("routing"):
        inside.append("compute_plan")
    if sw.get("compute"):
        top.append("effort")
    if sw.get("transfers"):
        top.append("compute")
    example = {"actions": actions, "settings": settings,
               "messages": [{"to": "Agent-3", "text": "I deliver the bread for o3 today."}], "post": "..."}
    if sw.get("sleep"):
        example["sleep"] = {"until": 12}
    if sw.get("compute"):
        example["effort"] = "medium"
    said = ("In this example the actions run today; the signal, the policy and the sleep start tomorrow, and while it "
            "sleeps the policy fires on every day its signal is true.\n" if policy and sw.get("sleep") else "")
    keep = (" (your settings and policies keep running" + (", and the wake still costs its credits" if sw.get("compute") else "")
            + ")") if policy or sw.get("compute") else ""
    return (f"""REPLY with one JSON object. Every field is optional; an empty object {{}} gives no new instructions{keep}.
Top level: {", ".join(f'"{k}"' for k in top)}. Inside "settings": {", ".join(f'"{k}"' for k in inside)}.
{json.dumps(example)}
""" + said).rstrip("\n")


# ---------------------------------------------------------------- the wake

def _history(history, day):
    """Events of the last 3 days, by type."""
    out = defaultdict(list)
    for e in history:
        if e["day"] > day - 4:
            out[e["type"]].append(e)
    return out


def _available(state, seller, good):
    listing = state["seat"][seller]["listings"][good]
    held = state["seat"][seller]["coin"] if good == "coin" else state["seat"][seller]["stock"][good]
    return min(listing["remaining"], max(0, held - listing["keep"]))


def _output(b):
    if b["type"] == "house" or b["level"] == 0:
        return 0
    return R.SLOTS[b["level"]] * R.RATE[b["level"]]


def _tag_header(m):
    t = m.get("tag")
    out = f" [{t['kind']} {t['good']} {t['number']}]" if t else ""
    return out + (f" [policy {m['policy']}]" if m.get("source") == "policy" else "")


def message_line(m, viewer=None):
    """A message as `viewer`'s wake shows it. Its proof span covers the whole line, header included. A group
    message names the other seats that received it (E6), never the viewer itself."""
    if m["broadcast"]:
        return f"to all from {m['from']}: {m['text']}"
    others = [s for s in m["to"] if s != viewer] if m.get("group") else []
    return (f"from {m['from']} (day {m['day']})" + (f" to you, {', '.join(others)}" if others else "")
            + _tag_header(m) + f": {m['text']}")


def _flags_of(state, seat):
    return sorted(n for n, f in state["seat"][seat]["auto"]["flags"].items() if f["raised"])


def roster_line(state, seat, viewer):
    """A roster line: production, the post preview, and (when switched on) flags and sleep status. The audit checks
    every roster span against this text."""
    bs = sorted((b for b in state["buildings"].values() if b["owner"] == seat and b["type"] != "house"),
                key=lambda b: (-_output(b), E._bnum(b["id"])))[:2]
    post = state["seat"][seat]["post"]
    head = post["text"].encode("utf-8")[:60].decode("utf-8", "ignore").replace("\n", " ")
    line = (f"{seat}: " + (", ".join(f"{b['type']} L{b['level']}" for b in bs) or "no production")
            + (f' | post v{post["version"]}: "{head}"' if post["version"] else " | no post"))
    a = state["seat"][seat]["auto"]
    if A.on(state, "flags") and _flags_of(state, seat):
        line += " | flags: " + ", ".join(_flags_of(state, seat)[:A.MAX_FLAGS])
    if A.on(state, "sleep") and a["sleep"]:
        wake_pol = a["wake_policy"] or {}
        wakes = wake_pol.get("from") == "any" or viewer in (wake_pol.get("from") or [])
        line += f" | asleep until {a['sleep']['until']}" + (" (your messages wake it)" if wakes else "")
    return line


def _price_text(visit, g):
    extra = visit.get("premium", {}).get(g, 0) - visit["sold"][g]
    p = visit["price"][g]
    return f"{p + 1} coin for the next {extra}, then {p}" if extra > 0 else f"{p} coin"


def trader_line(visit, day):
    goods = "; ".join(f"{g} at {_price_text(visit, g)} ({T.available(visit, g, day)} left)"
                      if visit["open"] <= day else f"{g} at {_price_text(visit, g)} (up to {visit['quota'][g]})"
                      for g in sorted(visit["price"], key=R.GOODS.index))
    if visit.get("standing"):
        return f"{visit['id']} (daily, OPEN): buys {goods}"
    when = ("standing, " if visit.get("flat") else "") + f"days {visit['open']}-{visit['close']}"
    state = "OPEN" if visit["open"] <= day else f"opens day {visit['open']}"
    return f"{visit['id']} ({when}, {state}): buys {goods}"


def _signal_text(sig, name=lambda x: x):
    """`name` maps a signal id to how the reader sees it: the id in the seat's own wake, the place elsewhere."""
    k = sig["kind"]
    if k in ("all", "any"):
        return f"{k}({', '.join(name(x) for x in sig['of'])})"
    bits = [sig.get("seat"), sig.get("good"), sig.get("tag"), sig.get("flag"),
            "from " + ",".join(sig["from"]) if sig.get("from") else None]
    cmp = f" {sig['op']} {sig['n']}" if "op" in sig else ""
    return " ".join([k] + [str(b) for b in bits if b]) + cmp


def _policy_text(pol, name=lambda x: x):
    do = pol["do"]
    if "give" in do:
        act = f"give {do['give']} {do['qty']} {do['good']}"
    elif "fill" in do:
        act = f"fill a request for {do['good']} (up to {do['max']})"
    elif "compute" in do:
        act = f"send {do['compute']} {do['credits']} credits of tomorrow's grant"
    else:
        act = f"send {do['send']} [{do['tag']} {do['good']} {do['number']}]"
    return f"when {name(pol['when'])} ({pol['trigger']}) -> {act}"


def _fmt_val(v):
    if isinstance(v, bool):
        return "true" if v else "false"
    if v is None:
        return "null"
    return str(v)


def machine_signal_line(state, owner, sid, external=False, readers=None):
    """Deterministic single-line summary of one E10 machine signal (used in wake rendering and audit span proofs).
    `readers` is an optional `M.reader_index(state)` shared by every line of one wake."""
    sig = state["seat"][owner]["auto"]["machine"]["signals"][sid]
    settled = sig.get("yesterday", sig)
    pub = f"{owner}/{sid}" if external else sid
    pub_tag = ", published" if f"{owner}/{sid}" in (state.get("library") or {}) else ""
    if sig.get("import"):
        if sig.get("import_broken"):
            head = f"{'external ' if external else ''}signal {pub} ({sig['name']}) [import {sig['import']} BROKEN]"
            val_part = f"BROKEN ({sig.get('import_error') or sig['error']})"
        else:
            head = (f"{'external ' if external else ''}signal {pub} ({sig['name']}) "
                    f"[import {sig['import']} v{sig.get('import_version', 1)}; {sig['kind']} v{sig['version']}]")
            val_part = f"BROKEN ({sig['error']})" if sig["broken"] else _fmt_val(settled["value"])
    else:
        head = f"{'external ' if external else ''}signal {pub} ({sig['name']}) [{sig['kind']} v{sig['version']}{pub_tag}]"
        if sig["broken"]:
            val_part = f"BROKEN ({sig['error']})"
        else:
            val_part = _fmt_val(settled["value"])
    parts = [f"{head} = {val_part}"]
    if settled["prev_value"] is not None:
        parts.append(f"prev={_fmt_val(settled['prev_value'])}")
    if settled["rose"]:
        parts.append("ROSE")
    if sig["kind"] != "computed" and sig["last_write_day"]:
        parts.append(f"written d{sig['last_write_day']}")
    if pub_tag and not external and "initial" in sig:
        parts.append(f"initial={_fmt_val(sig['initial'])}")
    if sig["kind"] == "computed" and not external and not sig.get("import"):
        parts.append(f"expr={json.dumps(sig['expr'], separators=(',', ':'))}")
    if not external:
        readers = M.downstream_readers(state, owner, sid, readers)
        if readers:
            parts.append("read by: " + ", ".join(readers))
    return "; ".join(parts)


def machine_missing_line(owner, ref_name):
    return f"external signal {owner}/{ref_name} [BROKEN: missing]"


def _loops_text(loops):
    """Plain-words summary of a firing's loop passes and what ended each loop."""
    parts = []
    for lp in loops:
        n = lp["passes"]
        where = f" at {lp['ended_step']}" if lp.get("ended_step") and lp["ended_step"] != lp["path"] else ""
        parts.append(f"{lp['kind']} {lp['path']}: {n} {'pass' if n == 1 else 'passes'}, ended by {lp['ended']}{where}")
    return "; ".join(parts)


def machine_policy_line(state, seat, pid):
    """Deterministic single-line summary of one E10 machine policy with its true last-3-days window (including idle days)."""
    m = state["seat"][seat]["auto"]["machine"]
    r = m["policies"][pid]
    day = state["day"]
    hist_by_day = {h["day"]: h for h in m["history"].get(pid, []) if day - 3 <= h["day"] < day}
    window = list(range(max(1, day - 3), day))
    if window:
        parts = []
        for wd in window:
            h = hist_by_day.get(wd)
            if h is None:
                parts.append(f"d{wd} idle")
            else:
                parts.append(
                    f"d{wd} {h['outcome']}"
                    + (f" ({h['steps_ok']}/{h['steps_total']})" if "steps_ok" in h else "")
                    + (f" [{_loops_text(h['loops'])}]" if h.get("loops") else "")
                    + (f": {h['reason']}" if h.get("reason") else "")
                )
        h_s = "; last 3d: " + ", ".join(parts)
    else:
        h_s = "; not fired yet"
    if r.get("import"):
        if r.get("import_broken"):
            return f"policy {pid} ({r['name']}) [import {r['import']} BROKEN: {r.get('import_error') or 'broken'}]{h_s}"
        return f"policy {pid} ({r['name']}) [import {r['import']} v{r.get('import_version', 1)}]{h_s}"
    pub_tag = ", published" if f"{seat}/{pid}" in (state.get("library") or {}) else ""
    when_s = json.dumps(r["when"], separators=(",", ":"))
    do_s = json.dumps(r["do"], separators=(",", ":"))
    els_s = f"; else={json.dumps(r['else'], separators=(',', ':'))}" if r["else"] else ""
    return f"policy {pid} ({r['name']}) [v{r['version']}{pub_tag}]: when={when_s}; do={do_s}{els_s}{h_s}"


FREE_LOOKUPS_PER_WAKE = M.FREE_LOOKUPS_PER_WAKE
LOOKUP_COST = M.LOOKUP_COST
normalize_lookup_targets = M.normalize_lookup_targets
lookup_step_cost = M.lookup_step_cost


def is_lookup_request(reply):
    """Whether a decoded reply is an in-turn machine lookup request: {"read": ["Agent-2", ...]}."""
    return isinstance(reply, dict) and M.valid_lookup_targets(reply.get("read"))


def render_lookup(state, seat, targets, base_wake):
    """Append a read-only Machine lookup section for `targets` to `base_wake`, returning a new Wake with proved spans."""
    sec = _Section("Machine lookup", None)
    seen = set()
    seat_map = {s.casefold(): s for s in state["seats"]}
    ridx = None
    for raw in targets:
        target = seat_map.get(raw.strip().lstrip("@").casefold())
        if target is None:
            sec.add(f"unknown {'agent' if state['switches'].get('machines') else 'seat'} {raw!r}")
            continue
        if target in seen:
            continue
        seen.add(target)
        if target == seat:
            sec.add(f"{target}: your own machine is shown in your wake above (not counted as a lookup)")
            continue
        m = state["seat"][target]["auto"].get("machine")
        if not m:
            sec.add(f"{target}: no machine")
            continue
        budget = M.seat_node_budget(state)
        sec.add(f"--- Machine of {target} (read-only; nodes yesterday {m.get('nodes_used_yesterday', 0)}/{budget}) ---")
        if m["reserves"]:
            sec.add(f"{target} reserves: " + E._fmt(m["reserves"]))
        if ridx is None:
            ridx = M.reader_index(state)
        for sid in sorted(m["signals"], key=M._sig_num):
            line = machine_signal_line(state, target, sid, external=False, readers=ridx)
            sec.add(line, key=f"lookup_sig:{target}:{sid}", body=line)
        for pid in m["policy_order"]:
            if pid in m["policies"]:
                line = machine_policy_line(state, target, pid)
                sec.add(line, key=f"lookup_policy:{target}:{pid}", body=line)
        if not m["signals"] and not m["policy_order"]:
            sec.add(f"{target}: no signals or policies yet")
    sec.add(f'Send your final JSON reply for today (or another {{"read": [...]}} lookup; first {M.FREE_LOOKUPS_PER_WAKE} '
            f'machines per wake are free, then {M.LOOKUP_COST} credit per additional machine).')
    prefix = base_wake.prompt
    offset = len(prefix.encode("utf-8"))
    add_text, add_spans, _ = _assemble([sec])
    new_spans = dict(base_wake.spans)
    for k, (a, b) in add_spans.items():
        if k not in new_spans:
            new_spans[k] = (offset + a, offset + b)
    return Wake(seat, base_wake.day, prefix + add_text, new_spans, dict(base_wake.shown), dict(base_wake.omitted),
                base_wake.counts_manual, base_wake.world_bytes, base_wake.world_tokens)


def machine_catalog_line(state, owner, sid):
    sig = state["seat"][owner]["auto"]["machine"]["signals"][sid]
    settled = sig.get("yesterday", sig)
    val = "BROKEN" if sig["broken"] else _fmt_val(settled["value"])
    rise = " ROSE" if settled["rose"] else ""
    prev = f"; prev={_fmt_val(settled['prev_value'])}" if settled["prev_value"] is not None else ""
    return f"{owner}/{sid} ({sig['name']}) [{sig['kind']} v{sig['version']}] = {val}{rise}{prev}"


def _days_text(days):
    return f"d{days[0]}" if days[0] == days[-1] else f"d{days[0]}-d{days[-1]}"


def machine_problem_lines(state, seat):
    """E10 (the owner, 2026-11-24): the seat's refused or failed policy firings since its last wake, grouped by policy
    and reason (count, days, the latest reason, and who got there first when the engine knows), and the days its
    policies found no actions left (machine.note_wake gathers them)."""
    m = state["seat"][seat]["auto"]["machine"]
    shown = m.get("problems_shown") or {}
    since = shown.get("since")
    head = f"Problems since your last wake (day {since})" if since else "Problems since your program started"
    groups, budget = shown.get("groups", []), shown.get("budget", [])
    if not groups and not budget:
        return [f"{head}: none"]
    out = [f"{head}:"]
    for g in sorted(groups, key=lambda g: (g["days"][0], g["name"], g["key"])):
        n = len(g["days"])
        if g.get("kind") == "import":
            line = f"{g['name']} ({g['pid']}, import {g['entry']}): BROKEN ({_days_text(g['days'])}): {g['reason']}"
        else:
            line = (f"{g['name']} ({g['pid']}): refused {'once' if n == 1 else f'{n} times'} ({_days_text(g['days'])}): "
                    f"{g['reason']}")
        if g["first"]:
            line += "; " + ", ".join(f"{who} got there first on {k} of those days" if n > 1 else f"{who} got there first"
                                     for who, k in sorted(g["first"].items(), key=lambda kv: (-kv[1], kv[0])))
        out.append(line)
    if budget:
        pols = {p for b in budget for p in b["policies"]}
        days = sorted({b["day"] for b in budget})

        def span(values):
            lo, hi = min(values), max(values)
            return f"{lo}" if lo == hi else f"{lo} to {hi}"
        only = A.policy_actions(state)
        out.append(f"{len(pols)} {'policy' if len(pols) == 1 else 'policies'} found no actions left on {len(days)} "
                   f"day{'' if len(days) == 1 else 's'} ({_days_text(days)}); on those days your program asked for "
                   f"{span([b['asked'] for b in budget])} economic actions a day and had "
                   f"{span([b['had'] for b in budget])} left for policies; you have {A.shared_actions(state)} shared"
                   + (f" + {only} policy-only" if only else "") + " actions a day")
    return out


def machine_broke_line(b):
    """E10: one of the seat's signals that broke yesterday (a record of machine.note_breaks)."""
    return f"your signal {b['name']} ({b['signal']}) broke on day {b['day']}: {b['error']}"


def _policies_text(n):
    return f"{n} {'policy' if n == 1 else 'policies'}"


def machine_library_line(state):
    """E11: single-line summary of the settlement library (names, author, and importer count only)."""
    lib = state.get("library") or {}
    if not lib:
        return "LIBRARY: none"
    importers = M.library_importers(state)
    seat_idx = {s: i for i, s in enumerate(state["seats"])}
    order = sorted(
        lib.values(),
        key=lambda e: (seat_idx.get(e["author"], 999999), 0 if e["kind"] == "signal" else 1,
                       int(e["id"][1:]) if e["id"][1:].isdigit() else 999999, e["entry"]),
    )
    parts = []
    for info in order:
        n = len(importers.get(info["entry"], ()))
        parts.append(f"{info['entry']} ({info['name']}, {info['kind']} by {info['author']}, "
                     f"{n} {'importer' if n == 1 else 'importers'})")
    return "LIBRARY: " + "; ".join(parts)


def _machine_catalog(state, sec, authors):
    """E10 (the owner, 2026-11-24): other agents' signals in full lines while they fit, then every remaining signal
    by name, one line per agent. The names are never left out; a lookup shows the details."""
    if A.on(state, "castle") and M._castle_level(state) >= 2:
        sec.add(machine_library_line(state), force=True)
    entries = []                                    # (owner, signal name or None for the policy count, full line, key)
    for s in authors:
        mm = state["seat"][s]["auto"]["machine"]
        for sid in sorted(mm["signals"], key=M._sig_num):
            entries.append((s, mm["signals"][sid]["name"], machine_catalog_line(state, s, sid), f"msig_cat:{s}:{sid}"))
        if mm["policy_order"]:
            entries.append((s, None, f"{s} has {_policies_text(len(mm['policy_order']))}", None))
    sec.add(f'Details of any agent\'s signals and policies: reply {{"read": ["{authors[0]}"]}}.', force=True)
    # compact[k]: the bytes of the name lines for entries[k:]; an agent's entries are adjacent, its policy count last
    compact, k = [0] * (len(entries) + 1), len(entries)
    while k > 0:
        owner, end = entries[k - 1][0], k
        names, count, tail = 0, 0, ""
        while k > 0 and entries[k - 1][0] == owner:
            k -= 1
            name = entries[k][1]
            if name is None:
                tail = _policies_text(len(state["seat"][owner]["auto"]["machine"]["policy_order"]))
            else:
                names, count = names + _b(name), count + 1
            sep = 2 if count and tail else 0                         # "; " between the names and the policy count
            compact[k] = _b(f"{owner}: ") + names + 2 * max(0, count - 1) + sep + _b(tail) + 1 + compact[end]
    for k, (owner, name, line, key) in enumerate(entries):
        if sec.used + _b(line) + 1 + compact[k + 1] > sec.budget - MARK:
            break
        sec.add(line, key=key, body=line if key else None)
    else:
        return
    groups = {}
    for owner, name, _, _ in entries[k:]:
        names, pols = groups.setdefault(owner, ([], []))
        (names if name is not None else pols).append(name)
    for owner, (names, pols) in groups.items():
        tail = _policies_text(len(state["seat"][owner]["auto"]["machine"]["policy_order"])) if pols else ""
        sec.add(f"{owner}: " + "; ".join(x for x in (", ".join(names), tail) if x), force=True)


def render(state, seat, history=()):
    """One seat's wake from the opening snapshot `state` (after `engine.open_day`). `history` holds the events of
    earlier days, for the digest and the roster."""
    day, me = state["day"], state["seat"][seat]
    B = budgets(state.get("switches"))
    hist = _history(history, day)
    sections = []

    # time
    sec = _Section("Time", B["time"])
    cost = E.compute_cost(state)
    surplus = E.compute_surplus(state)
    sec.add(f"Day {day} of {state['days']}; {state['days'] - day} days left after today. "
            + (f"Settlement value so far: {E.score(state)} (first priority); swarm compute surplus: {surplus} credits "
               "(second)" if surplus is not None else
               f"Settlement score so far: {E.score(state)}" + (f" (wealth gained {E.score(state) + cost}, minus {cost} for "
                                   f"{state.get('compute_charged', 0)} credits of thinking)" if A.on(state, "thrift") else ""))
            + "." + (" This is the last day: houses do not eat today." if day == state["days"] else ""))
    sections.append(sec)

    # own state
    sw = A.switches(state)
    goods = R.goods_for(sw)
    tradable = R.tradable_for(sw)
    sec = _Section(f"You: {seat}", B["state"])
    sec.add(f"coin {me['coin']}, debt {me['debt']}, workers today {me['workers']}")
    sec.add("stock: " + ", ".join(f"{g} {me['stock'][g]}" for g in goods))
    if sw.get("castle"):
        order_escrow = {}
        for o in state["orders"].values():
            if o["status"] == "open":
                for g, q in o["escrow"].get(seat, {}).items():
                    if q:
                        order_escrow[g] = order_escrow.get(g, 0) + q
        if order_escrow:
            sec.add("held in orders: " + E._fmt(order_escrow))
        castle_escrow = {g: q for g, q in (state.get("castle") or {}).get("escrow", {}).get(seat, {}).items() if q}
        if castle_escrow:
            sec.add("held in castle works: " + E._fmt(castle_escrow))
        mon_escrow = {}
        for proj in (state.get("monuments") or {}).get("projects", {}).values():
            for g, q in proj.get("escrow", {}).get(seat, {}).items():
                if q:
                    mon_escrow[g] = mon_escrow.get(g, 0) + q
        if mon_escrow:
            sec.add("held in monument projects: " + E._fmt(mon_escrow))
    else:
        escrow = E.escrow_of(state, seat)
        if escrow:
            sec.add("held in orders: " + E._fmt(escrow))
    for good, l in sorted(me["listings"].items()):
        sec.add(f"your listing: {good} {l['remaining']} (keep {l['keep']}), available now "
                f"{_available(state, seat, good)}")
    prio = me["priority"]
    sec.add("priority: " + (", ".join(prio[:12]) + (f" (+{len(prio) - 12} more in their order)"
                                                   if len(prio) > 12 else "") if prio else "none"))
    mine = sorted((b for b in state["buildings"].values() if b["owner"] == seat), key=lambda b: E._bnum(b["id"]))
    if len(mine) <= 12:
        for b in mine:
            if b["type"] == "house":
                desc = f"house L{b['level']}, active L{b['active']}"
            else:
                desc = f"{b['type']} L{b['level']}, staffed {b['staffed']}/{R.SLOTS.get(b['level'], 0)} yesterday"
            sec.add(f"{b['id']} {desc}" + (f" ({b['pending']} finishes tonight)" if b["pending"] else ""))
    else:
        groups = defaultdict(list)
        for b in mine:
            groups[(b["type"], b["level"], b["pending"])].append(b)
        for (kind, level, pending), bs in sorted(groups.items(), key=lambda kv: (kv[0][0], kv[0][1], str(kv[0][2]))):
            ids = ", ".join(b["id"] for b in bs[:8]) + (f" +{len(bs) - 8} more" if len(bs) > 8 else "")
            extra = (f"active levels {sorted(b['active'] for b in bs)}" if kind == "house"
                     else f"staffed {sum(b['staffed'] for b in bs)}/{len(bs) * R.SLOTS.get(level, 0)}")
            sec.add(f"{len(bs)} x {kind} L{level}" + (f" ({pending} pending)" if pending else "") + f": {extra}; {ids}")
    ghs = E.great_houses_of(state, seat)
    if ghs:
        gh_active = [a for m in ghs for a in m.get("active", (0,) * R.GREAT_HOUSE_EQUIVALENT)]
        sec.add(f"{len(ghs)} x great house (counts as {len(gh_active)} x house L4): active levels {sorted(gh_active)}")
    sec.add(f"note: {me['note']}" if me["note"] else "note: (empty)", key="note" if me["note"] else None,
            body=me["note"] or None)
    sections.append(sec)

    if any(sw.get(k) for k in ("policies", "flags", "sleep", "compute", "tags")):
        a = me["auto"]
        sec = _Section("Your automation", B["automation"])
        if sw.get("flags"):
            sec.add("your flags: " + (", ".join(_flags_of(state, seat)) or "none raised"))
        pending = sorted(set(a["pending"]) | ({"flags"} if a["flag_pending"] else set()))
        if pending:
            sec.add("changes that start tomorrow: " + ", ".join(pending))
        if sw.get("sleep"):
            wake_pol = a["wake_policy"]
            sec.add("wake policy: " + (f"signals {wake_pol['signals']}, messages from "
                                       f"{('any agent' if sw.get('machines') else 'any seat') if wake_pol['from'] == 'any' else wake_pol['from']} ({wake_pol['source']})"
                                       + (f", wakes at {wake_pol['effort']} effort" if wake_pol.get("effort") else "")
                                       if wake_pol else "none"))
        if sw.get("compute"):
            sec.add(f"compute: balance {a['balance']} (+{a['bonus']} bonus), today's effort "
                    f"{state['today'].get('effort', {}).get(seat, '-') if 'today' in state else '-'}, "
                    f"effort setting {a['effort_next'] or a['effort']} (it stays until you change it)")
            for t in a["ledger"][-3:]:
                sec.add(f"compute day {t['day']}: spent {t['spent']} ({t['effort'] or 'asleep'}), saved {t['saved']}, "
                        f"sent {t['sent']}, received {t['received']}, returned {t['returned']}, lost {t['lost']}, "
                        f"bonus {t['bonus']}" + (f", refunded {t['refund']} (failed wake)" if t.get("refund") is not None else ""))
        for sig in a["signals"]:                              # after the seat's status and ledger, which always fit
            v = a["values"].get(sig["id"], {})
            sec.add(f"signal {sig['id']} v{a['signals_v']} ({_signal_text(sig)}): "
                    f"{'true' if v.get('value') else 'false'}" + (f" (n={v['number']})" if v.get("number") is not None
                                                                  else "")
                    + (" ROSE today" if sig["id"] in a["rose"] else ""))
        for pol in a["policies"]:
            last = a["fired"].get(pol["id"])
            sec.add(f"policy {pol['id']} v{a['policies_v']}: {_policy_text(pol)}"
                    + (f"; last fired day {last['day']}: {last['outcome']}" if last else "; not fired yet"))
        sections.append(sec)

    # E10: "Your machine" grows as needed outside the fixed world budgets
    if sw.get("machines") and me["auto"].get("machine"):
        m = me["auto"]["machine"]
        sec = _Section("Your machine", None)
        for line in machine_problem_lines(state, seat):     # E10 (the owner, 2026-11-24): first, and never cut
            sec.add(line)
        hall_extra = M.hall_actions_of(state, seat)
        budget = M.seat_node_budget(state)
        th_extra = A.shared_actions(state) - sw.get("shared_actions", R.ACTIONS_PER_DAY)
        sec.add(f"nodes used yesterday: {m.get('nodes_used_yesterday', 0)}/{budget}"
                + (" [BUDGET HIT]" if m.get("budget_hit_yesterday") else "")
                + "; today settles after manual actions"
                + (f"; shared actions today: {A.shared_actions(state)} (+{th_extra} town hall)" if th_extra else "")
                + (f"; policy-only actions today: {A.policy_actions(state)}" if A.policy_actions(state) else "")
                + (f"; guild hall policy actions today: +{hall_extra}" if hall_extra else ""))
        for b in m.get("broke", ()):                    # E10: a signal that broke yesterday (it may have woken you)
            if b["day"] == day - 1:
                line = machine_broke_line(b)
                sec.add(line, key=f"mbroke:{seat}:{b['signal']}", body=line)
        if m["reserves"]:
            sec.add("reserves: " + E._fmt(m["reserves"]))
        if m["pending_patch"]:
            sec.add("pending machine edits (start tomorrow): " + ", ".join(sorted(m["pending_patch"])))
        ridx = M.reader_index(state)
        for sid in sorted(m["signals"], key=M._sig_num):
            line = machine_signal_line(state, seat, sid, external=False, readers=ridx)
            sec.add(line, key=f"msig:{seat}:{sid}", body=line)
        for owner, ref_name, tsid in M.external_refs_of_seat(state, seat):
            if tsid is None:
                line = machine_missing_line(owner, ref_name)
                sec.add(line, key=f"msig_missing:{owner}:{ref_name}", body=line)
            else:
                line = machine_signal_line(state, owner, tsid, external=True)
                sec.add(line, key=f"msig:{owner}:{tsid}", body=line)
        for pid in m["policy_order"]:
            if pid in m["policies"]:
                line = machine_policy_line(state, seat, pid)
                sec.add(line, key=f"mpolicy:{seat}:{pid}", body=line)
        if not m["signals"] and not m["policy_order"]:
            sec.add("no machine signals or policies yet")
        sections.append(sec)

    # digest
    sec = _Section("Settlement", B["digest"])
    totals = {g: sum(state["seat"][s]["stock"][g] for s in state["seats"]) for g in goods}
    sec.add("stock: " + ", ".join(f"{g} {totals[g]}" for g in goods))
    made, eaten = defaultdict(int), defaultdict(int)
    for e in hist["resource_flow"]:
        if e["day"] == day - 1 and e["data"]["cause"] == "production":
            made[e["data"]["item"]] += e["data"]["qty"]
        if e["day"] == day - 1 and e["data"]["cause"] == "consumption":
            eaten[e["data"]["item"]] -= e["data"]["qty"]
    sec.add("made yesterday: " + (E._fmt(dict(made)) or "nothing") + "; eaten yesterday: "
            + (E._fmt(dict(eaten)) or "nothing"))
    active = defaultdict(int)
    needs = defaultdict(int)
    for b in state["buildings"].values():
        if b["type"] == "house" and not b["pending"] == "build":
            active[b["active"]] += 1
            for g, q in R.HOUSE_NEEDS[b["active"]].items():
                needs[g] += q
    for m in (state.get("monuments") or {}).get("built", ()):
        if m["kind"] == "great house":
            for a in m.get("active", (0,) * R.GREAT_HOUSE_EQUIVALENT):
                active[a] += 1
                for g, q in R.HOUSE_NEEDS[a].items():
                    needs[g] += q
    sec.add("houses by active level: " + ", ".join(f"L{k} {v}" for k, v in sorted(active.items())))
    short = [g for g in goods if totals[g] < needs[g]]
    sec.add("shortages: " + (", ".join(f"{g} (stock {totals[g]}, houses eat {needs[g]})" for g in short)
                             or "none"))
    for good in tradable:
        offers = [(s, _available(state, s, good)) for s in state["seats"]
                  if good in state["seat"][s]["listings"] and s != seat]
        offers = sorted((o for o in offers if o[1] > 0), key=lambda o: (-o[1], state["seats"].index(o[0])))[:3]
        for seller, avail in offers:
            sec.add(f"listing: {seller} offers {avail} {good}", key=f"listing:{seller}:{good}")
    sections.append(sec)

    # roster
    sec = _Section("Agents" if sw.get("machines") else "Seats", B["roster"])   # E10: agents act; seats are places
    others = [s for s in state["seats"] if s != seat]
    contacted = defaultdict(int)
    for mid, msg in state["messages"].items():
        if not msg["broadcast"] and seat in msg["to"] and msg["day"] > day - 4:
            contacted[msg["from"]] = max(contacted[msg["from"]], msg["day"])
    partners = defaultdict(int)
    for e in hist["resource_flow"]:
        if e["seat"] == seat and e["data"]["cause"] in ("give", "take"):
            partners[e["data"]["counterpart"]] = max(partners[e["data"]["counterpart"]], e["day"])
    picked = []
    for group in (contacted, {s: 0 for s in me["subscribe"]}, partners):
        for s in sorted(group, key=lambda s: (-group[s], state["seats"].index(s))):
            if s not in picked and s != seat and len(picked) < ROSTER_CONTACTS:
                picked.append(s)
    start = (ROSTER_ROTATION * day) % len(others) if others else 0
    walk = [s for s in others[start:] + others[:start] if s not in picked]
    picked += walk[:ROSTER_ROTATION]
    for s in picked:
        sec.add(roster_line(state, s, seat), key=f"roster:{s}")
    sec.left_out += len(others) - len(picked)
    sections.append(sec)

    # traders (E3) and standing monument buyers (E11): every visible visit, with a proof span
    visible = [v for v in sorted(state.get("traders", {}).values(), key=lambda v: int(v["id"][1:]))
               if T.visible(v, day, state)]
    standing = list(T.standing_visits(state).values())
    if visible or standing:
        sec = _Section("Traders", B["traders"])
        sec.add('sell: ["sell", visit, good, qty] to an OPEN visit; traders are not orders')
        for v in visible + standing:
            sec.add(trader_line(v, day), key=f"trader:{v['id']}")
        sections.append(sec)

    # the settlement's automation, for discovery and adoption: a daily rotation through the other seats
    catalog = None                                   # E10: (section, authors), to shrink its full lines if needed
    if sw.get("policies"):
        sec = _Section("Automation in the settlement", B["catalog"])
        if sw.get("machines"):
            m_authors = [s for s in others if state["seat"][s]["auto"].get("machine")
                         and (state["seat"][s]["auto"]["machine"]["signals"]
                              or state["seat"][s]["auto"]["machine"]["policy_order"])]
            if m_authors:
                start = day % len(m_authors)
                catalog = (sec, m_authors[start:] + m_authors[:start])
                _machine_catalog(state, sec, catalog[1])
            else:
                if A.on(state, "castle") and M._castle_level(state) >= 2:
                    sec.add(machine_library_line(state), force=True)
                sec.add("no other agent has machine signals or policies yet")
        else:
            authors = [s for s in others if state["seat"][s]["auto"]["signals"] or state["seat"][s]["auto"]["policies"]]
            if authors:
                start = day % len(authors)
                for s in authors[start:] + authors[:start]:
                    a = state["seat"][s]["auto"]
                    place = {x["id"]: f"s{k + 1}" for k, x in enumerate(a["signals"])}
                    for k, pol in enumerate(a["policies"]):
                        sec.add(f"{A.public_ref(s, 'policies', k, a['policies_v'])}: {_policy_text(pol, place.get)}")
                    for k, sig in enumerate(a["signals"]):
                        sec.add(f"{A.public_ref(s, 'signals', k, a['signals_v'])}: {_signal_text(sig, place.get)}")
            else:
                sec.add("no seat has signals or policies yet")
        sections.append(sec)

    # orders
    sec = _Section("Castle orders", B["orders"])
    sec.add('deliver: ["deliver", order, good, qty]; an order takes only what it still needs')
    if sw.get("castle") and state.get("castle"):
        castle = state["castle"]
        lvl = castle["level"]
        if lvl >= R.CASTLE_MAX_LEVEL:
            sec.add(f"Castle level {lvl}: COMPLETE (guild halls, wineries and monuments unlocked)")
        else:
            need = {g: q - castle["delivered"].get(g, 0) for g, q in castle["bill"].items()
                    if q - castle["delivered"].get(g, 0) > 0}
            mine_c = castle["escrow"].get(seat, {})
            sec.add(f'Castle level {lvl} -> {lvl + 1}: still needs {E._fmt(need) or "nothing"}; deliver with ["deliver", "castle", good, qty]'
                    + (f" (you delivered {E._fmt(mine_c)})" if mine_c else ""))
        n = len(state["seats"])
        if n < 3:       # the manual's contributor minimums (2, temple wine 3) are capped at the seat count
            sec.add(f"This settlement has {n} agent{'s' if n > 1 else ''}: a monument needs deliveries from only {n} "
                    f"different agent{'s' if n > 1 else ''} (the temple: wine from {n}).")
        mons = state.get("monuments") or {}
        built = mons.get("built") or []
        if built:
            sec.add("Monuments built: " + ", ".join(
                f"{m['kind']} ({m['owner']})" if m["kind"] == "great house" else m["kind"] for m in built
            ))
        for kind in sorted(mons.get("projects") or {}):
            proj = mons["projects"][kind]
            need = {g: q - proj["delivered"].get(g, 0) for g, q in proj["bill"].items()
                    if q - proj["delivered"].get(g, 0) > 0}
            mine_p = proj["escrow"].get(seat, {})
            req_c = min(R.MONUMENTS[kind]["min_contributors"], len(state["seats"]))
            missing = R.monument_missing_contributors(kind, proj["escrow"], len(state["seats"]))
            more_txt = (
                " (" + ", ".join(f"needs {n} more {lbl}{'s' if n != 1 else ''}" for n, lbl in missing) + ")"
                if missing else ""
            )
            owner_txt = f" (owner {proj['opener']})" if kind == "great house" else ""
            sec.add(f'Monument {kind}{owner_txt}: still needs {E._fmt(need) or "nothing"}; '
                    f'contributors {len(proj["escrow"])}/{req_c}{more_txt}; '
                    f'deliver with ["deliver", "{kind}", good, qty]'
                    + (f" (you delivered {E._fmt(mine_p)})" if mine_p else ""))
    elif sw.get("guild_halls") and state.get("castle"):
        castle = state["castle"]
        if castle["level"] >= 1:
            sec.add("Castle level 1: COMPLETE (guild halls unlocked; build with [\"build\", \"guild hall\"])")
        else:
            need = {g: q - castle["delivered"].get(g, 0) for g, q in castle["bill"].items()
                    if q - castle["delivered"].get(g, 0) > 0}
            mine_c = castle["escrow"].get(seat, {})
            sec.add(f'Castle level 0 -> 1: still needs {E._fmt(need) or "nothing"}; deliver with ["deliver", "castle", good, qty]'
                    + (f" (you delivered {E._fmt(mine_c)})" if mine_c else ""))
    open_orders = [o for o in state["orders"].values() if o["status"] == "open"]
    open_orders.sort(key=lambda o: (seat not in o["escrow"], o["deadline"], int(o["id"][1:])))
    for o in open_orders[:ORDERS_FULL]:
        still = {g: q - o["delivered"].get(g, 0) for g, q in o["basket"].items()}
        sec.add(f"{o['id']}: still needs {E._fmt({g: q for g, q in still.items() if q}) or 'nothing'}; "
                f"last delivery day {o['deadline']}"
                + (f"; you delivered {E._fmt(o['escrow'][seat])}" if seat in o["escrow"] else ""))
    rest = open_orders[ORDERS_FULL:]
    if rest:
        sec.add("more open orders: " + "; ".join(
            f"{o['id']} needs " + "/".join(f"{o['basket'][g] - o['delivered'].get(g, 0)} {g}"
                                             for g in tradable if g in o["basket"])
            + f" by day {o['deadline']}" for o in rest[:ORDER_IDS]))
        sec.left_out += max(0, len(rest) - ORDER_IDS)
    sections.append(sec)

    # posts
    sec = _Section("Posts", B["posts"])
    shown_posts = []
    for author in [seat] + me["subscribe"]:
        post = state["seat"][author]["post"]
        if post["version"] and sec.add(f"[{author} v{post['version']}] {post['text']}",
                                       key=f"post:{author}:{post['version']}", body=post["text"]):
            shown_posts.append([author, post["version"]])
    sections.append(sec)

    # inbox
    sec = _Section("Inbox", B["inbox"])
    shown_msgs = []
    trigger = me["auto"].get("trigger")
    direct = sorted((m for m in state["messages"].values() if not m["broadcast"]
                     and m["delivery"].get(seat) == "queued" and m["due"] <= day),
                    key=lambda m: (m["id"] != trigger, m["day"], int(m["id"][1:])))
    used, deferred = 0, 0
    for m in direct:
        line = message_line(m, seat)
        if not deferred and len(shown_msgs) < DIRECT_MAX and used + _b(line) + 1 <= INBOX["direct"]:
            sec.add(line, key=f"message:{m['id']}", body=line)
            shown_msgs.append(m["id"])
            used += _b(line) + 1
        else:
            deferred += 1
    if deferred:
        sec.add(f"({deferred} more direct messages wait for your next wakes)")
    order = state["today"]["order"] if "today" in state else state["seats"]
    casts = sorted((m for m in state["messages"].values() if m["broadcast"]
                    and m["delivery"].get(seat) == "queued" and m["due"] == day),
                   key=lambda m: (order.index(m["from"]), int(m["id"][1:])))
    if casts:                                   # round-robin: each recipient starts at a different sender, so the
        k = state["seats"].index(seat) % len(casts)       # last sender in the day's order still reaches most seats
        casts = casts[k:] + casts[:k]
    used, count = 0, 0
    for m in casts:
        line = message_line(m)
        if count < BROADCAST_MAX and used + _b(line) + 1 <= INBOX["broadcast"]:
            sec.add(line, key=f"message:{m['id']}", body=line)
            shown_msgs.append(m["id"])
            used += _b(line) + 1
            count += 1
    if len(casts) > count:
        sec.add(f"({len(casts) - count} broadcasts were not shown to you)")
    used = 0
    for n in me["notices"]:
        if n["day"] != day - 1:
            continue
        if n["kind"] == "expired":
            line = f"notice: your message {n['message']} to {n['recipient']} expired unread"
        else:
            line = f"notice: your broadcast {n['message']} was shown to {n['shown']} of {n['of']} {'agents' if sw.get('machines') else 'seats'}"
        if used + _b(line) + 1 <= INBOX["notices"]:
            sec.add(line)
            used += _b(line) + 1
    sections.append(sec)

    # log
    sec = _Section("Your log (last 3 days)", B["log"])
    lines = [line for line in state["log"][seat] if line["day"] >= day - 3]
    own = [line for line in lines if line["kind"] in ("own", "notice")]
    refusals = [line for line in own if line["text"].startswith("refused")]
    if len(refusals) > LOG_REFUSALS:
        grouped = defaultdict(int)
        for line in refusals:
            grouped[line["text"].split(":", 1)[-1].strip()] += 1
        own = [line for line in own if not line["text"].startswith("refused")]
        own += [{"day": day - 1, "kind": "own", "text": f"refused {n} times: {why}"} for why, n in grouped.items()]
    incoming = defaultdict(int)
    for line in lines:
        if line["kind"] == "in":
            incoming[line["text"]] += 1
    entries = [(f"day {line['day']}: {line['text']}", f"log:{line['day']}:{i}") for i, line in enumerate(own)]
    entries += [(f"{text}" + (f" (x{n})" if n > 1 else ""), None) for text, n in incoming.items()]
    for text, key in entries[:LOG_LINES]:
        sec.add(text, key=key)
    sec.left_out += max(0, len(entries) - LOG_LINES)
    sections.append(sec)

    prompt, spans, omitted = _assemble(sections)
    system_tokens = _manual_tokens(tuple(sorted(state.get("switches", {}).items())))
    machines_on = bool(sw.get("machines"))

    def world_tokens():
        if not machines_on:
            return system_tokens + count_tokens(prompt)[0]
        world_text = _assemble([s for s in sections if s.title != "Your machine"])[0]
        return count_tokens(world_text)[0]          # E10 (the owner): the manual does not count

    ceiling = R.WAKE_TOKENS - FRAMING_TOKENS
    if catalog is not None:          # E10: first, other agents' full signal lines become names (names are never cut)
        cat, authors = catalog
        while any(key for key, _ in cat.keys) and (over := world_tokens() - ceiling) > 0:
            smaller = _Section(cat.title, max(0, cat.used - max(400, 4 * over)))
            _machine_catalog(state, smaller, authors)
            cat.lines, cat.keys, cat.used = smaller.lines, smaller.keys, smaller.used
            prompt, spans, omitted = _assemble(sections)
    for title, pick, oldest_first in TRIM_ORDER:          # the token ceiling, enforced in a fixed order
        sec = next((s for s in sections if s.title.startswith(title)), None)
        while sec is not None and world_tokens() > ceiling:
            order = range(len(sec.lines)) if oldest_first else range(len(sec.lines) - 1, -1, -1)
            idx = next((i for i in order if pick(sec.lines[i], sec.keys[i][0], seat)), None)
            if idx is None:
                break
            key = sec.keys[idx][0]
            del sec.lines[idx], sec.keys[idx]
            sec.left_out += 1
            if key and key.startswith("message:"):
                shown_msgs.remove(key.split(":", 1)[1])      # a direct message stays queued for a later wake
            if key and key.startswith("post:"):
                _, author, version = key.split(":")
                shown_posts.remove([author, int(version)])
            prompt, spans, omitted = _assemble(sections)
    if machines_on:
        world_text = _assemble([s for s in sections if s.title != "Your machine"])[0]
        w_bytes, w_tokens = _b(world_text), count_tokens(world_text)[0]
    else:
        full_text = manual(state.get("switches")) + prompt
        w_bytes, w_tokens = _b(full_text), count_tokens(full_text)[0]
    return Wake(seat, day, prompt, spans, {"messages": shown_msgs, "posts": shown_posts}, omitted,
                not machines_on, w_bytes, w_tokens)


# What goes first when a wake is over the token ceiling: the oldest log lines, then subscribed posts (the last
# subscription first), then broadcasts, then the newest direct messages (they wait for a later wake), then roster
# lines, and the seat's own post last of all.
TRIM_ORDER = (
    ("Your log", lambda line, key, seat: True, True),
    ("Posts", lambda line, key, seat: bool(key) and not key.startswith(f"post:{seat}:"), False),
    ("Inbox", lambda line, key, seat: line.startswith("to all from "), False),
    ("Inbox", lambda line, key, seat: bool(key) and line.startswith("from "), False),
    ("Seats", lambda line, key, seat: True, False),
    ("Agents", lambda line, key, seat: True, False),
    ("Posts", lambda line, key, seat: bool(key), False),
)


def _assemble(sections):
    out, spans, omitted = bytearray(), {}, {}
    for s in sections:
        out += f"## {s.title}\n".encode("utf-8")
        for line, (key, body) in zip(s.lines, s.keys):
            start = len(out)
            out += (line + "\n").encode("utf-8")
            if key:
                end = start + _b(line)
                spans[key] = (end - _b(body), end) if body else (start, end)
        if s.left_out:
            out += f"({s.left_out} more left out)\n".encode("utf-8")
            omitted[s.title] = s.left_out
    return out.decode("utf-8"), spans, omitted
