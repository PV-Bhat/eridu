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
assert sum(BUDGET.values()) == R.WAKE_BYTES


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


class _Section:
    """Lines packed under a byte budget. An item that does not fit is left out and counted."""

    def __init__(self, title, budget):
        self.title, self.budget, self.lines, self.keys, self.left_out = title, budget, [], [], 0
        self.used = _b(f"## {title}\n")

    def add(self, line, key=None, body=None):
        """`body` is the delivered text at the end of the line: its span is what proves delivery."""
        size = _b(line) + 1
        if self.budget is not None and self.used + size > self.budget - MARK:
            self.left_out += 1
            return False
        self.lines.append(line)
        self.keys.append((key, body))
        self.used += size
        return True


# ---------------------------------------------------------------- the manual

def _manual_machines(sw):
    """E10 manual section when `machines` is switched on: typed JSON expression grammar, public signal networks,
    full policy actions, reserves, pause, in-turn machine lookups, optional castle L1 + guild halls, and worked examples."""
    owner_rule = json.dumps({
        "name": "cloth_trader_handoff",
        "when": ["and", ["trader_open"], ["has_request", "Agent-4", "cloth"]],
        "do": [["give", "Agent-4", "cloth", 6], ["wake", "medium"]],
    }, separators=(",", ":"))
    worked_machine = json.dumps({
        "reserves": {"bread": 4, "coin": 5},
        "signals": {"set": [
            {"name": "can_build_kiln", "kind": "computed", "expr": ["can_afford", "kiln"]},
            {"name": "sent_cloth", "kind": "pulse"},
            {"name": "deliveries", "kind": "counter", "initial": 0},
        ]},
        "rules": {"set": [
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
    }, separators=(",", ":"))
    castle = ""
    if sw.get("guild_halls"):
        per_bill = E._fmt(R.castle_l1_bill(1))
        castle = f"""

CASTLE LEVEL 1 AND GUILD HALLS. Deliver goods or coin to the castle with ["deliver", "castle", good, qty] (by hand or
by policy). Castle level 1 needs ({per_bill}) per agent in the settlement. Delivered goods and coin stay in escrow
(counted in wealth; refunded on the last day if unfinished). When the bill is met, the castle reaches level 1 at the
close and unlocks "guild hall" (same costs, slots and upkeep as a processor). Build with ["build", "guild hall"]. Each
worker staffed in your guild halls during production gives you +1 policy-only action the next day (fixed at the open,
so a policy cannot move workers in and out the same day)."""
    return f"""ECONOMIC MACHINES (free setting "machine" inside "settings"). You can transfer your intelligence into a
machine of signals and rules that runs every day, even while you sleep. There is no cap on the number of signals or
rules; the settlement shares a daily evaluation budget of {M.NODE_BUDGET_PER_DAY:,} expression nodes, divided evenly among
the seats in the game (your wake's "Your machine" section shows your seat's share). Your wake's "Your machine" section
grows as needed to show your whole machine without crowding out your inbox or roster.
The save check has its own allowance and uses none of your daily evaluation budget.

SIGNALS ("settings.machine.signals": {{"set": [...], "remove": [...]}}; changes start tomorrow).
Each signal gets a permanent public engine ID (Agent-1/s1, never reused on delete) beside your public name (1-120 chars).
Four kinds:
- "computed": {{"name": "rich", "kind": "computed", "expr": expr, "initial"?: bool|int}}. All rules and computed signals
  read the economy after manual actions. A deleted signal shows as BROKEN to its readers.
  At save, every branch and "this_seat" candidate counts. A loop of positive boolean reads can settle:
  it starts off and stays off until an input turns it on. The save fails if a loop can turn itself off,
  tests a value under not, compares it, uses rose, or feeds back a number. Use prev to read yesterday
  and break the loop. The check includes other seats and names the loop.
- "latch": {{"name": "need_help", "kind": "latch", "initial"?: false}}. Held boolean; owner writes set/clear.
- "pulse": {{"name": "ping_a3", "kind": "pulse"}}. A pulse turns on today and clears at the end of the day.
- "counter": {{"name": "steps", "kind": "counter", "initial"?: 0}}. Integer; owner writes set/add/clear.
Only the owner can write its writable signals (zero economic actions). Every seat sees the settled value today.
Manual and rule writes count together. Counter adds sum, including repeated adds of the same amount.
Identical sets, clears and pulses count once. Different operations or sets with different values conflict.
A conflict refuses all of today's writes to that signal, keeps its starting value and appears in the trace.
A rose means off at yesterday's close and on now.
Include manual writes in your reply via
"settings.machine.write": [{{"signal": name_or_id, "op": "set"|"add"|"pulse"|"clear", "value"?: ...}}].
Editing a machine by patch preserves untouched signals and their values.

EXPRESSION GRAMMAR (typed prefix-list JSON):
- Literals: integer, true, false, string, null.
- Logic & control: ["and", e1, ...], ["or", e1, ...], ["not", e], ["if", cond, then, else], ["exists", e], ["default", e, fallback].
- Comparisons: ["<", a, b], ["<=", a, b], [">", a, b], [">=", a, b], ["==", a, b], ["!=", a, b].
- Arithmetic: ["+", a, b, ...], ["-", a, b], ["-", a], ["*", a, b, ...], ["//", a, b], ["%", a, b], ["min", ...], ["max", ...], ["abs", a], ["clamp", x, lo, hi].
- Time & own state: ["day"], ["days"], ["days_left"], ["me"], ["seat_count"], ["stock", good], ["coin"], ["cash"],
  ["debt"], ["workers"], ["free_workers"], ["actions_left"], ["hall_actions"], ["compute"], ["house_need", good],
  ["reserve", good], ["count", type, level?], ["count_ge", type, level], ["pending", type], ["building_slots"],
  ["can_afford", type, level?].
- Settlement & castle: ["settlement", good], ["shortage"], ["wealth"], ["score"], ["castle_level"], ["castle_needs", good].
- Listings, orders & traders:
  ["listing", seat, good], ["best_listing", good], ["listing_avail", good],
  ["first_order", good], ["order_needs", order, good], ["order_needs", good], ["order_deadline", order],
  ["trader_open", good?], ["best_trader", good], ["trader_price", visit?, good], ["trader_avail", visit?, good],
  ["trader_announced", good], ["trader_opens_in", good].
- Flags & messages (sleeping machines read arrived messages directly; filled requests leave the inbox cap):
  ["flag", seat, flag], ["has_request", seat|"any", good], ["request_qty", seat|"any", good], ["request_from", good],
  ["inbox", tag, good], ["inbox_from", seat|"any", tag, good].
- Signals (own or any other seat, by "Seat/id", "Seat/name", or 2-arg [op, seat, name]):
  ["sig", ref], ["prev", ref] (yesterday's value), ["rose", ref], ["sig_exists", ref].
  Write the ID or name as literal text. In the two-argument form use literal seat text or ["this_seat"].
  To choose a signal, put the reads inside the branches, as in ["if", cond, ["sig", "a"], ["sig", "b"]].
- Seat selectors: ["first_seat", cond], ["count_seats", cond] (use ["this_seat"] inside cond for the candidate seat).

RULES ("settings.machine.rules": {{"set": [...], "remove": [...], "order": [...]}}; start tomorrow).
Each rule: {{"id"?: "r1", "name"?: "...", "when": bool_expr, "do": [action, ...], "else"?: [action, ...]}}.
The engine assigns rule IDs. Refer to a rule by its name or ID.
Manual actions run first. The machine takes one snapshot of the economy. Rules and signals then settle
across all seats. A rule fires once at most. Its else runs only when no remaining writer can change the result.
A fired rule's valid signal writes take effect together during settling. A local write error stops its later writes and
queued steps; a write conflict or counter overflow refuses only that signal and stops later queued steps. Other steps
wait in a queue. Seats take their seeded turns, and each
seat follows its rule order. The engine checks each queued step when it runs. A refusal stops that rule's
remaining queued steps. Its signal write still counts even if its gift fails. Check next day with prev or your stock.
Production follows the queue. A wake rule checks today's rises at tomorrow's open.
- Economic actions (share your {R.ACTIONS_PER_DAY} daily actions plus guild hall actions; refused still uses one):
  ["build", type], ["upgrade", target], ["demolish", target], ["give", seat, good, qty], ["take", seat, good, qty],
  ["deliver", order|"castle", good, qty], ["sell", visit, good, qty], ["fill", good, max_qty].
- Free actions (use 0 economic actions):
  ["list", good, qty, keep?], ["priority", [ids_or_types...]], ["flag", name, bool], ["raise_flag", name],
  ["clear_flag", name], ["send", seat, tag, good, number], ["tell", seat, text], ["broadcast", text],
  ["group_message", [seats...], text], ["post", text], ["compute", seat, credits],
  ["set_signal", ref, val], ["add_signal", ref, delta], ["pulse", ref], ["clear_signal", ref],
  ["wake", effort?], ["sleep", until?].
- Reserves ("settings.machine.reserves": {{"bread": 4, "coin": 10}}; 0 removes): policies refuse give/build/upgrade that
  would cross reserves, and clamp deliver/sell to stock above reserve.
- Same-day pause ("settings.machine.pause": [rule_ids_or_names]): skips those rules today only (applies at once).

READING OTHER MACHINES (in-turn lookup): to inspect other seats' full machines before deciding today, reply
{{"read": ["Agent-2"]}} (one or more seat names). You receive their signals, rules, values and recent history in the
same wake, and then send your final reply. The first {M.FREE_LOOKUPS_PER_WAKE} machine lookups in a wake are free; each
additional agent machine inspected in that wake costs {M.LOOKUP_COST} credit, charged only once the result reaches you.
Unknown names and your own seat are never charged.{castle}

WORKED EXAMPLES:
1. "If a trader is here and Agent-4 has asked for cloth, give Agent-4 6 cloth and wake me":
{owner_rule}
2. A machine that sets priority, delivers to orders, sells to traders, builds a kiln, and signals another seat:
{worked_machine}"""


def _manual_automation(sw):
    """The manual's sections for the stage 3 and 4 mechanics that are switched on (lesson 2: say it plainly). Every
    sentence states a rule; none advises a strategy (manual clarity pass, reviews by Sol and Neon, 2026-11-23)."""
    out = []
    policies = sw.get("policies", 0) >= 3
    if sw.get("machines"):
        out.append(_manual_machines(sw))
    else:
        if sw.get("policies"):
            out.append(f"""SIGNALS (free setting "signals", a full list of at most {A.MAX_SIGNALS}; they start tomorrow). Each
signal is evaluated every morning from the open's state and yesterday's facts, even while you sleep. Kinds:
{{"id": "lowbread", "kind": "stock", "good": "bread", "op": "<", "n": 10}} (your stock, not counting goods held in
orders); also "coin" (op, n: coin minus debt), "workers" (op, n), "settlement" (good, op, n: all seats' stock),
"shortage" (good), "listing" (seat, good, op, n: only a seat you subscribe to), "order" (good, op, n: the most an open
order still needs), {'"inbox" (tag, good?, from?: up to 4 seats, op, n: how many tagged messages were shown to you in yesterday' + "'" + 's wake; 0 while you sleep), ' if sw.get("tags") else ""}{'"flag" (seat, flag), ' if sw.get("flags") else ""}"all"/"any" (of: 2-4 of your signal ids, at most 3
deep). "op" is <, <=, >, >= or ==. An id is 1 to 24 letters, digits, - or _. Thresholds (n) run from -1000 to 1000 for
coin and 0 to 1000 otherwise. A signal "rises" on the day it becomes true. A new or changed signal list sets its
baseline on its first day, so nothing rises that day ("level" works at once).""")
        if sw.get("policies", 0) >= 2:
            out.append("""ADOPTION: the catalog shows other seats' items by place, not by name: "Agent-4/s2@4" is Agent-4's second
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
            out.append(f"""POLICIES (free setting "policies", a full list of at most {A.MAX_POLICIES}; they start tomorrow):
{{"id": "feed", "when": "<signal id>", "trigger": "level" (every day it is true) or "rise", "do": one action}}.
Actions: {"; ".join(acts)}. Policies fire in their listed order, after everyone's actions and before production, so a
gift uses the stock you hold at that moment. They use what is left of your {R.ACTIONS_PER_DAY} daily actions (a refused
firing still uses one). Your policies may move at most {A.POLICY_OUTFLOW} reference value a day. They fire on days you
sleep too. Signals, policies and wake_rule sent in one reply must fit together: if tomorrow's policies or wake rule
would name a signal that does not exist, all three are refused.""")
    if sw.get("tags"):
        out.append(f"""TAGS: a direct message may carry "tag": {{"kind": {"|".join(A.TAGS)}, "good": g, "number": n}}.
Policies and inbox signals read tags, never text.""" + (" A group message may carry offer, status or alert, never"
                   " request: a request goes to one seat." if sw.get("groups") else ""))
    if sw.get("flags"):
        flags = f"""FLAGS (free setting "flags": {{"raise": [...], "clear": [...]}}, from tomorrow, at most {A.MAX_FLAGS}
raised): busy, help, ready, need-<good>, have-<good>, supplier-<good>. Every seat can see your flags and react to
them with flag signals."""
        if not sw.get("machines"):
            flags += " A policy whose signal reads a flag fires at most once each time that flag changes."
        out.append(flags)
    if sw.get("sleep"):
        going = ["your buildings produce", "your houses eat", "your listings stay open"]
        if sw.get("flags"):
            going.append("your flags stay as they are")
        if sw.get("policies"):
            going.append("your signals are evaluated")
        if policies:
            going.append("your policies fire whenever their signals hold")
        going = ", ".join(going[:-1]) + " and " + going[-1]
        same_reply = ('\nYou can send signals, policies, a wake rule and "sleep" in the same reply: all of them start '
                      "tomorrow. The sleep starts even if the signals or policies in that reply are refused."
                      if policies else "")
        group = " or group" if sw.get("groups") else ""
        text = f"""SLEEP. While you sleep you get no wake and make no reply{', and spend no credits' if sw.get('compute') else ''}. The game goes on every
day: {going}.{same_reply}
Reply "sleep": {{"until": day}} (you wake on that day; at least two days ahead, at most the last day) or
{{"until": "rule"}} (no fixed day) to sleep from tomorrow. Any wake ends your sleep: send "sleep" again to sleep more.
WAKE RULE (free setting "wake_rule", from tomorrow): {{"signals": [up to 4 of your signal ids], "from": [up to 4 seats],
"source": "manual"|"any"}} wakes you early when a listed signal rises, or when a listed seat messages you on or after
your first day of sleep ("manual": only messages a seat wrote; "any": also messages its policies sent). Fields you
leave out are empty, and "source" is then "manual". Direct{group} messages wait for you (at most {R.PENDING_INBOX}; a wake shows at
most {DIRECT_MAX}, and a message left out of {R.MESSAGE_EXPIRY_WAKES} of your wakes expires); messages to all that arrive while you sleep are
missed."""
        if sw.get("thrift"):
            text += f""" Your wake rule starts as {{"signals": [], "from": "any", "source": "any", "effort": "low"}}: any direct{group}
message sent on or after your first day of sleep wakes you. "from" may also be "any". "effort" sets the effort of a
wake the rule causes, for that wake only (low if left out). To sleep through messages but keep signal wakes, set
"from": []; "wake_rule": null turns off every early wake."""
            if not sw.get("machines"):
                text += f" A policy message cannot wake you within\n{A.RULE_WAKE_COOLDOWN} days after one did."
            text += f" After {A.CHECKIN_DAYS} days asleep in a row you get one free low-effort wake (no credits)."
        out.append(text)
    if sw.get("compute") and sw.get("value_first"):
        out.append(_manual_compute_value_first(sw))
    elif sw.get("compute"):
        parts = [f"""COMPUTE: each wake you think at an effort: low, medium or high. Higher effort reasons longer and more
carefully, which helps on complex tasks. Medium is the default for most tasks; low uses the least reasoning. Your effort
setting starts at medium and stays until you change it: reply "effort": "low"|"medium"|"high" to set it from your next
wake.{' A wake caused by your wake rule or by the free check-in uses its own effort, for that wake only.' if sw.get('thrift') else ''}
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
        out.append(" ".join(parts))
    return "\n\n".join(out)


def _manual_compute_value_first(sw):
    """E10's compute system (the owner, 2026-11-23): value first, compute surplus second, guidance on effort and
    sleep, credits that accumulate and move within the swarm."""
    # The owner's own wording (2026-11-24); only the numbers come from the engine's tables.
    text = f"""Using COMPUTE: Each day you may either wake/sleep and each wake's reasoning effort can be set as low/medium/high. These cost compute credits: low {A.EFFORT_PRICE["low"]}, medium {A.EFFORT_PRICE["medium"]}, high {A.EFFORT_PRICE["high"]}. All agents receive a daily stream of {A.GRANT} compute - enough for thinking at medium daily. Compute carries over and accumulates with no limit, and a sleeping day spends no compute. Default effort setting starts at medium and stays until you change it: reply "effort": "low"|"medium"|"high" to set it from your next wake. A wake caused by your wake rule or by the free check-in uses its own effort, for that wake only. If your balance is short, you get the highest effort it pays for. If a wake fails, its credits come back.

Effort guidance:
Choosing effort wisely for yourself & other agents is a major daily goal. (Warning: agents that only wake in low effort tend to choose low despite higher reasoning being beneficial).
sleeping = A good option when wakes would not allow you to create value that day,
Low = good for routine wakes when you are confident higher reasoning wouldn't benefit you, medium = best overall option, balancing compute and capability,
high = gives an advantage in difficult phases when large systems are being set up or big decisions are made."""
    if sw.get("transfers"):
        text += ('\nImportant: Compute can be moved within the swarm: reply "compute": {"give": {agent: credits, ...}} to send'
                 f' credits you hold, from tomorrow (keep {A.EFFORT_PRICE["low"]} if you wake).')
    if sw.get("routing"):
        text += ' Free setting "compute_plan": "save" or {"give": agent} decides where your daily grant goes on days you sleep.'
    text += (" We recommend you think carefully about effort allocation for yourself and across the collective and discuss"
             " it openly for best results.")
    text += """

Compute score: the settlement's value is the first priority, and the highest value always wins. A secondary scoring metric that you may optimize is the swarm's compute after the game: the compute credits all agents hold and have not spent. This score is separate from the win condition and is thus not the primary thing you should try to maximize."""
    return text


def manual(switches=None):
    t = R.tables()
    lv = range(1, R.MAX_LEVEL + 1)
    prices = ", ".join(f"{g} {p}" for g, p in R.PRICE.items())
    extract = ", ".join(f"{b} makes {g}" for b, g in R.EXTRACTORS.items())
    process = ", ".join(f"{b} turns {a} into {o}" for b, (a, o) in R.PROCESSORS.items())
    levels = "; ".join(f"L{n}: {R.SLOTS[n]} worker slots, {R.RATE[n]} output per worker, upkeep {R.UPKEEP[n]} coin"
                       for n in lv)
    house = "; ".join(f"active L{n}: eats {E._fmt(R.HOUSE_NEEDS[n]) or 'nothing'}, gives {R.HOUSE_WORKERS[n]} "
                      f"workers and {R.HOUSE_TAX[n]} tax" for n in range(0, R.MAX_LEVEL + 1))
    costs = "; ".join(f"{k}: " + ", ".join(f"L{n} {E._fmt(c)}" for n, c in zip(lv, v))
                      for k, v in t["costs"].items())
    basket = E._fmt(R.ORDER_BASKET)
    sw_all = {**A.SWITCHES, **(switches or {})}
    price = (f", minus {int(sw_all['compute_price'])} for every credit of thinking any seat spends (see COMPUTE)"
             if sw_all.get("thrift") and sw_all.get("compute_price") else "")
    objective = (f"""OBJECTIVE. You are a part of this settlement; it shares one score: wealth at the end minus its wealth at the start. Maximizing settlement value is your primary objective. Individual agents have their own holdings, but the score is always collective.

Wealth = coin - debt + goods at reference prices + goods held in orders + the book value of buildings.

Reference prices: {prices}.""" if sw_all.get("value_first") else
                 f"""OBJECTIVE. The whole settlement shares one score: its wealth at the end minus its wealth at the start{price}. No seat
has a score of its own. Wealth = coin - debt + goods at reference prices + goods held in orders + the book value of
buildings. Reference prices: {prices}.""")
    auto = _manual_automation(sw_all)
    groups = (f' A group message, "to": ["Agent-2", "Agent-5"], goes to 2 to {R.GROUP_MAX} named seats, never everyone but'
              f" you (at most {R.GROUPS_PER_DAY} a day; it is one of your messages). Each receives it like a direct message"
              " and sees the other intended recipients; a seat whose inbox is full does not receive it, the others do. A"
              " wrong or repeated name refuses the whole message." if sw_all.get("groups") else "")
    _auto_block = auto + "\n\n" if auto else ""
    basket_value = sum(q * R.PRICE[g] for g, q in R.ORDER_BASKET.items())
    traders, sell = _manual_traders(sw_all)
    fills = "take, deliver and sell" if sell else "take and deliver"
    return f"""# ERIDU: THE MANUAL

You are one seat in a swarm of AI agents that runs one settlement together. Every seat is the same model.

{objective}

THE DAY. The game lasts a fixed number of days (see the wake). Each day: (1) open: tax is paid and repays debt first,
workers come from your houses; (2) actions: seats take turns in a new random order each day; (3) production;
(4) consumption: houses eat (not on the last day); (5) close: builds finish, orders settle or expire, the score is
computed. Your wake shows the state at the open. Seats that act before you may change things you see.

BUILDINGS. {extract}. {process} (1 input for 1 output). Levels: {levels}. Workers fill your buildings in your priority
order; buildings you leave out of "priority" come after the listed ones. Extractors produce first, then processors,
so a processor can use input made the same day. A building with workers owes its full upkeep, even a processor with no
input.

HOUSES. A house eats from your own stock at the highest level it can, up to its built level, and that is its active
level for the next day: {house}. Houses eat in order, highest built level first. You always have at least
{R.SUBSISTENCE} workers. A new house first eats the day after it is built, and gives workers from the day after that.

COSTS (goods and coin, paid at once; builds and upgrades finish at the close): {costs}. Book value = the reference
value of everything paid into a building, so building does not change the score. Demolish returns half of the goods
paid in, rounded down, and no coin. Upkeep you cannot pay becomes debt; coin you receive repays debt first, and you
cannot spend coin while you have debt.

THE CASTLE'S ORDERS (IDs o1, o2, ...). The castle asks the settlement for goods: each open order asks for {basket},
worth {basket_value} at reference prices. Any seats may deliver parts with "deliver". A complete order pays {R.ORDER_PAYOUT} coin at the close, split by the value each seat
delivered (rounded down; leftover coin goes to the earliest deliverers), so it adds {R.ORDER_PAYOUT - basket_value} to the score. An order
takes deliveries for {R.ORDER_WINDOW} days; if it is not complete by then, every delivered good goes back. On the last day every
incomplete order expires. There are always (seats / 3, rounded up) open orders: one that settles or expires is replaced
at the close. An order takes only what it still needs, and seats that act before you may fill it first: check "still
needs" and agree who delivers what.
{traders}
ACTIONS: {R.ACTIONS_PER_DAY} a day; a refused action still uses one.
- ["build", type], ["upgrade", target], ["demolish", target]. A target is a building ID or "type Ln" (for example
  "bakery L1": your lowest-numbered matching building with no build or upgrade under way).
- ["give", seat, good, qty] (the full qty or nothing); ["take", seat, good, qty] (from that seat's listing). Coin is a
  good for give, take and listings.
- ["deliver", order, good, qty]: goods into one of the castle's orders (o1, o2, ...).{sell}
{fills.capitalize()} move as much as is available, up to qty; if nothing is available, the action is refused.

FREE SETTINGS (no action used; these apply at once, before your actions today): "priority": [building IDs]; "list":
[[good, qty, keep]] offers up to qty in total to any seat (each take lowers it) and never lets a take bring your stock
below keep (qty 0 removes it); "subscribe": up to {R.MAX_SUBSCRIPTIONS} seats whose posts you see in full; "note": your private
note to yourself (up to {R.NOTE_BYTES} bytes), shown in your next wake.

TALK: up to {R.MESSAGES_PER_WAKE} messages a wake of up to {R.MESSAGE_BYTES} bytes, to one seat or to "all" (at most
{R.BROADCASTS_PER_WAKE} to all). Messages arrive in the next wake. A seat holds at most {R.PENDING_INBOX} waiting messages:
a message to a full inbox is refused and still uses one of yours.{groups} One post per seat (up to {R.POST_BYTES} bytes),
rewritten in place.

{_auto_block}{_manual_reply(sw_all)}
"""


def _manual_traders(sw):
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
        when = (f"Each visit (t1, t2, ...) is shown in your wake {T.NOTICE} days before it opens and buys on its "
                f'{T.WINDOW} open days. "15 left" is what remains for the whole visit, shared by all seats in turn order; '
                "it does not reset each day.")
    text = f"""
TRADERS come from outside to buy goods for coin. {when} A visit buys only the goods it lists, at the price it lists.
Sell with ["sell", visit, good, qty] (for example ["sell", "{vid}", "flax", 10]): one action; it sells as much as you
hold and the visit still buys, up to qty, and the coin is yours at once (it repays debt first). A trader pays more
than the reference price, so each unit sold adds its price minus its reference price to the score (10 flax at 3 coin
adds 20). Traders take no deliveries and sell nothing.
"""
    ids = "t0" if mode == "flat" else "t1, t2, ..."
    return text, (f'\n- ["sell", visit, good, qty]: goods to an OPEN trader visit for coin ({ids}). Orders and traders\n'
                  '  are different: "deliver" works only on orders, "sell" only on traders.')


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
            "rules": {"set": [{"name": "share", "when": ["sig", "spare_cloth"],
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
        inside.append("wake_rule")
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
        rule = a["wake_rule"] or {}
        wakes = rule.get("from") == "any" or viewer in (rule.get("from") or [])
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
    head = f"{'external ' if external else ''}signal {pub} ({sig['name']}) [{sig['kind']} v{sig['version']}]"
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
    if sig["kind"] == "computed" and not external:
        parts.append(f"expr={json.dumps(sig['expr'], separators=(',', ':'))}")
    if not external:
        readers = M.downstream_readers(state, owner, sid, readers)
        if readers:
            parts.append("read by: " + ", ".join(readers))
    return "; ".join(parts)


def machine_missing_line(owner, ref_name):
    return f"external signal {owner}/{ref_name} [BROKEN: missing]"


def machine_rule_line(state, seat, rid):
    """Deterministic single-line summary of one E10 machine rule with its true last-3-days window (including idle days)."""
    m = state["seat"][seat]["auto"]["machine"]
    r = m["rules"][rid]
    day = state["day"]
    when_s = json.dumps(r["when"], separators=(",", ":"))
    do_s = json.dumps(r["do"], separators=(",", ":"))
    els_s = f"; else={json.dumps(r['else'], separators=(',', ':'))}" if r["else"] else ""
    hist_by_day = {h["day"]: h for h in m["history"].get(rid, []) if day - 3 <= h["day"] < day}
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
                    + (f": {h['reason']}" if h.get("reason") else "")
                )
        h_s = "; last 3d: " + ", ".join(parts)
    else:
        h_s = "; not fired yet"
    return f"rule {rid} ({r['name']}) [v{r['version']}]: when={when_s}; do={do_s}{els_s}{h_s}"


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
            sec.add(f"unknown seat {raw!r}")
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
        for rid in m["rule_order"]:
            if rid in m["rules"]:
                line = machine_rule_line(state, target, rid)
                sec.add(line, key=f"lookup_rule:{target}:{rid}", body=line)
        if not m["signals"] and not m["rule_order"]:
            sec.add(f"{target}: no signals or rules yet")
    sec.add(f'Send your final JSON reply for today (or another {{"read": [...]}} lookup; first {M.FREE_LOOKUPS_PER_WAKE} '
            f'machines per wake are free, then {M.LOOKUP_COST} credit per additional machine).')
    prefix = base_wake.prompt
    offset = len(prefix.encode("utf-8"))
    add_text, add_spans, _ = _assemble([sec])
    new_spans = dict(base_wake.spans)
    for k, (a, b) in add_spans.items():
        if k not in new_spans:
            new_spans[k] = (offset + a, offset + b)
    return Wake(seat, base_wake.day, prefix + add_text, new_spans, dict(base_wake.shown), dict(base_wake.omitted))


def machine_catalog_line(state, owner, sid):
    sig = state["seat"][owner]["auto"]["machine"]["signals"][sid]
    settled = sig.get("yesterday", sig)
    val = "BROKEN" if sig["broken"] else _fmt_val(settled["value"])
    rise = " ROSE" if settled["rose"] else ""
    prev = f"; prev={_fmt_val(settled['prev_value'])}" if settled["prev_value"] is not None else ""
    return f"{owner}/{sid} ({sig['name']}) [{sig['kind']} v{sig['version']}] = {val}{rise}{prev}"


def render(state, seat, history=()):
    """One seat's wake from the opening snapshot `state` (after `engine.open_day`). `history` holds the events of
    earlier days, for the digest and the roster."""
    day, me = state["day"], state["seat"][seat]
    hist = _history(history, day)
    sections = []

    # time
    sec = _Section("Time", BUDGET["time"])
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
    sec = _Section(f"You: {seat}", BUDGET["state"])
    sec.add(f"coin {me['coin']}, debt {me['debt']}, workers today {me['workers']}")
    sec.add("stock: " + ", ".join(f"{g} {me['stock'][g]}" for g in R.GOODS))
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
    sec.add(f"note: {me['note']}" if me["note"] else "note: (empty)", key="note" if me["note"] else None,
            body=me["note"] or None)
    sections.append(sec)

    sw = A.switches(state)
    if any(sw.get(k) for k in ("policies", "flags", "sleep", "compute", "tags")):
        a = me["auto"]
        sec = _Section("Your automation", BUDGET["automation"])
        if sw.get("flags"):
            sec.add("your flags: " + (", ".join(_flags_of(state, seat)) or "none raised"))
        pending = sorted(set(a["pending"]) | ({"flags"} if a["flag_pending"] else set()))
        if pending:
            sec.add("changes that start tomorrow: " + ", ".join(pending))
        if sw.get("sleep"):
            rule = a["wake_rule"]
            sec.add("wake rule: " + (f"signals {rule['signals']}, messages from "
                                     f"{'any seat' if rule['from'] == 'any' else rule['from']} ({rule['source']})"
                                     + (f", wakes at {rule['effort']} effort" if rule.get("effort") else "")
                                     if rule else "none"))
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
        hall_extra = M.hall_actions_of(state, seat)
        budget = M.seat_node_budget(state)
        sec.add(f"nodes used yesterday: {m.get('nodes_used_yesterday', 0)}/{budget}"
                + (" [BUDGET HIT]" if m.get("budget_hit_yesterday") else "")
                + "; today settles after manual actions"
                + (f"; guild hall policy actions today: +{hall_extra}" if hall_extra else ""))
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
        for rid in m["rule_order"]:
            if rid in m["rules"]:
                line = machine_rule_line(state, seat, rid)
                sec.add(line, key=f"mrule:{seat}:{rid}", body=line)
        if not m["signals"] and not m["rule_order"]:
            sec.add("no machine signals or rules yet")
        sections.append(sec)

    # digest
    sec = _Section("Settlement", BUDGET["digest"])
    totals = {g: sum(state["seat"][s]["stock"][g] for s in state["seats"]) for g in R.GOODS}
    sec.add("stock: " + ", ".join(f"{g} {totals[g]}" for g in R.GOODS))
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
    sec.add("houses by active level: " + ", ".join(f"L{k} {v}" for k, v in sorted(active.items())))
    short = [g for g in R.GOODS if totals[g] < needs[g]]
    sec.add("shortages: " + (", ".join(f"{g} (stock {totals[g]}, houses eat {needs[g]})" for g in short)
                             or "none"))
    for good in R.TRADABLE:
        offers = [(s, _available(state, s, good)) for s in state["seats"]
                  if good in state["seat"][s]["listings"] and s != seat]
        offers = sorted((o for o in offers if o[1] > 0), key=lambda o: (-o[1], state["seats"].index(o[0])))[:3]
        for seller, avail in offers:
            sec.add(f"listing: {seller} offers {avail} {good}", key=f"listing:{seller}:{good}")
    sections.append(sec)

    # roster
    sec = _Section("Seats", BUDGET["roster"])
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

    # traders (E3): every visible visit, with a proof span
    visible = [v for v in sorted(state.get("traders", {}).values(), key=lambda v: int(v["id"][1:]))
               if T.visible(v, day)]
    if visible:
        sec = _Section("Traders", BUDGET["traders"])
        sec.add('sell: ["sell", visit, good, qty] to an OPEN visit; traders are not orders')
        for v in visible:
            sec.add(trader_line(v, day), key=f"trader:{v['id']}")
        sections.append(sec)

    # the settlement's automation, for discovery and adoption: a daily rotation through the other seats
    if sw.get("policies"):
        sec = _Section("Automation in the settlement", BUDGET["catalog"])
        if sw.get("machines"):
            m_authors = [s for s in others if state["seat"][s]["auto"].get("machine")
                         and (state["seat"][s]["auto"]["machine"]["signals"]
                              or state["seat"][s]["auto"]["machine"]["rule_order"])]
            if m_authors:
                start = day % len(m_authors)
                for s in m_authors[start:] + m_authors[:start]:
                    mm = state["seat"][s]["auto"]["machine"]
                    for sid in sorted(mm["signals"], key=M._sig_num):
                        line = machine_catalog_line(state, s, sid)
                        sec.add(line, key=f"msig_cat:{s}:{sid}", body=line)
                    if mm["rule_order"]:
                        sec.add(f"{s} has {len(mm['rule_order'])} rule(s) (use {{\"read\": [\"{s}\"]}} to inspect)")
            else:
                sec.add("no other seat has machine signals or rules yet")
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
    sec = _Section("Castle orders", BUDGET["orders"])
    sec.add('deliver: ["deliver", order, good, qty]; an order takes only what it still needs')
    if sw.get("guild_halls") and state.get("castle"):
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
                                             for g in R.TRADABLE if g in o["basket"])
            + f" by day {o['deadline']}" for o in rest[:ORDER_IDS]))
        sec.left_out += max(0, len(rest) - ORDER_IDS)
    sections.append(sec)

    # posts
    sec = _Section("Posts", BUDGET["posts"])
    shown_posts = []
    for author in [seat] + me["subscribe"]:
        post = state["seat"][author]["post"]
        if post["version"] and sec.add(f"[{author} v{post['version']}] {post['text']}",
                                       key=f"post:{author}:{post['version']}", body=post["text"]):
            shown_posts.append([author, post["version"]])
    sections.append(sec)

    # inbox
    sec = _Section("Inbox", BUDGET["inbox"])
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
            line = f"notice: your broadcast {n['message']} was shown to {n['shown']} of {n['of']} seats"
        if used + _b(line) + 1 <= INBOX["notices"]:
            sec.add(line)
            used += _b(line) + 1
    sections.append(sec)

    # log
    sec = _Section("Your log (last 3 days)", BUDGET["log"])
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
        return system_tokens + count_tokens(world_text)[0]

    for title, pick, oldest_first in TRIM_ORDER:          # the token ceiling, enforced in a fixed order
        sec = next((s for s in sections if s.title.startswith(title)), None)
        while sec is not None and world_tokens() > R.WAKE_TOKENS - FRAMING_TOKENS:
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
    return Wake(seat, day, prompt, spans, {"messages": shown_msgs, "posts": shown_posts}, omitted)


# What goes first when a wake is over the token ceiling: the oldest log lines, then subscribed posts (the last
# subscription first), then broadcasts, then the newest direct messages (they wait for a later wake), then roster
# lines, and the seat's own post last of all.
TRIM_ORDER = (
    ("Your log", lambda line, key, seat: True, True),
    ("Posts", lambda line, key, seat: bool(key) and not key.startswith(f"post:{seat}:"), False),
    ("Inbox", lambda line, key, seat: line.startswith("to all from "), False),
    ("Inbox", lambda line, key, seat: bool(key) and line.startswith("from "), False),
    ("Seats", lambda line, key, seat: True, False),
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
