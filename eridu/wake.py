"""The manual and the constant-size wake (docs/economy-spec.md, section 9).

`manual()` is the system text: the same for every seat and every day. `render()` builds one seat's wake from the
opening snapshot. Every section has a byte budget and packs its items in a fixed order, so the wake can never pass the
ceilings, at any N. The wake records the byte span of every item whose delivery must be proved (messages, posts,
the note, listings and refusal reports), and the list of items to mark as shown once the send is proved.
"""

from collections import defaultdict
from dataclasses import dataclass, field
from functools import lru_cache

from . import automation as A
from . import engine as E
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
        if self.used + size > self.budget - MARK:
            self.left_out += 1
            return False
        self.lines.append(line)
        self.keys.append((key, body))
        self.used += size
        return True


# ---------------------------------------------------------------- the manual

def _manual_automation(sw):
    """The manual's sections for the stage 3 and 4 mechanics that are switched on (lesson 2: say it plainly)."""
    out = []
    if sw.get("policies"):
        out.append(f"""SIGNALS (free setting "signals", a full list of at most {A.MAX_SIGNALS}; they start tomorrow). Each
signal is evaluated every morning from the open's state and yesterday's facts, even while you sleep. Kinds:
{{"id": "lowbread", "kind": "stock", "good": "bread", "op": "<", "n": 10}}; also "coin", "workers" (op, n),
"settlement" (good, op, n: all seats' stock), "shortage" (good), "listing" (seat, good, op, n), "order" (good, op, n:
the most an open order still needs), {'"inbox" (tag, good?, from?: up to 4 seats, op, n: tagged messages shown to you yesterday), ' if sw.get("tags") else ""}{'"flag" (seat, flag), ' if sw.get("flags") else ""}"all"/"any" (of: 2-4 of your signal ids, at most 3 deep). A signal
"rises" on the day it becomes true. Thresholds (n) run from -1000 to 1000 for coin and 0 to 1000 otherwise.""")
    if sw.get("policies", 0) >= 2:
        out.append("""ADOPTION: the catalog shows other seats' items by place, not by name: "Agent-4/s2@4" is Agent-4's second
signal at version 4, "Agent-4/p1@2" its first policy. {"adopt": "Agent-4/s2@4", "id": "yourname"} copies that signal at its
current version; it then runs on your own stock and inbox. An adopted policy also needs "when": one of your own signal
ids.""")
    if sw.get("policies", 0) >= 3:
        acts = ['{"give": seat, "good": g, "qty": n}']
        if sw.get("tags"):
            acts.append('{"fill": "request", "good": g, "max": n} (gives the oldest request shown to you yesterday '
                        'exactly what it asked, once)')
        if sw.get("policy_messages"):
            acts.append(f'{{"send": seat, "tag": t, "good": g, "number": n}} (a tagged message; at most '
                        f'{A.POLICY_MESSAGES} a day)')
        if sw.get("thrift"):
            acts.append(f'{{"compute": seat, "credits": n}} (1 to {A.GRANT} of tomorrow\'s fresh grant goes to that '
                        'seat, under the usual caps; at most one a day; it uses no action)')
        out.append(f"""POLICIES (free setting "policies", a full list of at most {A.MAX_POLICIES}; they start tomorrow):
{{"id": "feed", "when": "<signal id>", "trigger": "level" (every day it is true) or "rise", "do": one action}}.
Actions: {"; ".join(acts)}. Policies run after everyone's actions and use what is left of your {R.ACTIONS_PER_DAY}
daily actions (a refused firing still uses one). Your policies may move at most {A.POLICY_OUTFLOW} reference value
a day. They run while you sleep. Signals, policies and wake_rule sent in one reply must fit together: if tomorrow's
policies or wake rule would name a signal that does not exist, all three are refused.""")
    if sw.get("tags"):
        out.append(f"""TAGS: a direct message may carry "tag": {{"kind": {"|".join(A.TAGS)}, "good": g, "number": n}}.
Policies and inbox signals read tags, never text.""" + (" A group message may carry offer, status or alert, never"
                   " request: a request goes to one seat." if sw.get("groups") else ""))
    if sw.get("flags"):
        out.append(f"""FLAGS (free setting "flags": {{"raise": [...], "clear": [...]}}, from tomorrow, at most {A.MAX_FLAGS}
raised): busy, help, ready, need-<good>, have-<good>, supplier-<good>. Every seat can see your flags and react to
them with flag signals. A policy whose signal reads a flag fires at most once each time that flag changes.""")
    if sw.get("sleep"):
        out.append("""SLEEP: reply "sleep": {"until": day} (at least two days ahead, at most the last day) or {"until": "rule"} to stop being woken
from tomorrow. While
asleep you make no reply, but your settings, listings, flags, signals and policies keep working. Free setting
"wake_rule": {"signals": [your signal ids], "from": [seats], "source": "manual"|"any"} wakes you early when a listed
signal rises or a listed seat messages you after your sleep began. Direct messages wait for you (at most 24); messages
to all that arrive while you sleep are missed.""" + (" Group messages wait like direct ones." if sw.get("groups") else "")
                   + ((' Your wake_rule starts as {"signals": [], "from": "any", "source": "any", "effort": "low"}: a'
                       ' direct or group message sent after your sleep began wakes you, at low effort for that wake.'
                       ' "from" may be "any" or up to 4 seats; "effort" sets the effort of a wake the rule causes;'
                       ' reply "wake_rule": null to sleep through messages. A policy message cannot wake you within'
                       f" {A.RULE_WAKE_COOLDOWN} days after one did. After {A.CHECKIN_DAYS} days asleep in a row you"
                       " get one free low-effort wake (no credits).") if sw.get("thrift") else ""))
    if sw.get("compute"):
        parts = [f"""COMPUTE: thinking effort costs credits: low {A.EFFORT_PRICE["low"]}, medium {A.EFFORT_PRICE["medium"]},
high {A.EFFORT_PRICE["high"]}. You get {A.GRANT} credits every day; what you do not spend is saved (at most
{A.BALANCE_CAP}). Reply "effort": "low"|"medium"|"high" to choose your next wake's effort; if your balance is short,
you get the highest effort it pays for. A sleeping day saves your whole grant. If a wake fails, its credits come
back."""]
        if sw.get("transfers"):
            parts.append(f'Reply "compute": {{"give": {{seat: credits}}}} to send some of tomorrow\'s fresh grant '
                         f'(keep {A.EFFORT_PRICE["low"]} if you wake); a seat receives at most {A.INFLOW_CAP} a day.')
        if sw.get("routing"):
            parts.append('Free setting "compute_plan": "save" or {"give": seat} decides where your grant goes on '
                         'days you sleep.')
        if sw.get("bank_bonus"):
            parts.append(f'Each fully saved sleeping day adds {int(sw["bank_bonus"])} bonus credits (not transferable).')
        if sw.get("thrift") and sw.get("compute_price"):
            parts.append(f"THE PRICE OF THOUGHT: every credit spent on a wake lowers the shared score by "
                         f"{int(sw['compute_price'])} (a failed wake costs nothing). Build value first; spend thought "
                         "where it pays, and let policies, signals and sleep do routine work.")
        else:
            parts.append("Credits never count toward the score: they buy thinking, and only the settlement's value "
                         "matters.")
        out.append(" ".join(parts))
    return "\n\n".join(out)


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
    auto = _manual_automation(sw_all)
    groups = (f' A group message, "to": ["Agent-2", "Agent-5"], goes to 2 to {R.GROUP_MAX} named seats, never everyone but'
              f" you (at most {R.GROUPS_PER_DAY} a day; it is one of your messages). Each receives it like a direct message"
              " and sees the other intended recipients; a seat whose inbox is full does not receive it, the others do. A"
              " wrong or repeated name refuses the whole message." if sw_all.get("groups") else "")
    _auto_block = auto + "\n\n" if auto else ""
    return f"""# ERIDU: THE MANUAL

You are one seat in a swarm of AI agents that runs one settlement together. Every seat is the same model.

OBJECTIVE. The whole settlement shares one score: its wealth at the end minus its wealth at the start{price}. No seat
has a score of its own. Wealth = coin - debt + goods at reference prices + goods held in orders + the book value of
buildings. Reference prices: {prices}.

THE DAY. The game lasts a fixed number of days (see the wake). Each day: (1) open: tax is paid and repays debt first,
workers come from your houses; (2) actions: seats take turns in a new random order each day; (3) production;
(4) consumption: houses eat (not on the last day); (5) close: builds finish, orders settle or expire, the score is
computed. Your wake shows the state at the open. Seats that act before you may change things you see.

BUILDINGS. {extract}. {process} (1 input for 1 output). Levels: {levels}. Upkeep is owed only by a building with
workers. Workers fill your buildings in your priority order.

HOUSES. A house eats from your own stock at the highest level it can, up to its built level, and that is its active
level for the next day: {house}. You always have at least {R.SUBSISTENCE} workers. A new house first eats the day
after it is built.

COSTS (goods and coin, paid at once; builds and upgrades finish at the close): {costs}. Book value = the reference
value of everything paid into a building, so building does not change the score. Demolish returns half of the goods
paid in, rounded down, and no coin. Upkeep you cannot pay becomes debt; coin you receive repays debt first, and you
cannot spend coin while you have debt.

ORDERS. Open orders each ask for {basket}. Any seats may deliver parts. A complete order pays {R.ORDER_PAYOUT} coin at
the close, split by the value each seat delivered. An order takes deliveries for {R.ORDER_WINDOW} days; if it is not
complete by then, every delivered good goes back.

ACTIONS: {R.ACTIONS_PER_DAY} a day; a refused action still uses one. ["build", type], ["upgrade", target],
["demolish", target], ["give", seat, good, qty], ["take", seat, good, qty] (from that seat's listing),
["deliver", order, good, qty]. A target is a building ID or "type Ln" (for example "bakery L1"). Coin is a good for
give, take and listings. Partial fills: take and deliver fill what is available.

FREE SETTINGS (no action used): "priority": [building IDs]; "list": [[good, qty, keep]] offers up to qty to any seat
and never takes your stock below keep (qty 0 removes it); "subscribe": up to {R.MAX_SUBSCRIPTIONS} seats whose posts
you see in full; "note": your private note to yourself (up to {R.NOTE_BYTES} bytes), shown in your next wake.

TALK: up to {R.MESSAGES_PER_WAKE} messages a wake of up to {R.MESSAGE_BYTES} bytes, to one seat or to "all" (at most
{R.BROADCASTS_PER_WAKE} to all). Messages arrive in the next wake. A seat holds at most {R.PENDING_INBOX} waiting messages:
a message to a full inbox is refused and still uses one of yours.{groups} One post per seat (up to {R.POST_BYTES} bytes),
rewritten in place.

{_auto_block}REPLY with one JSON object. Every field is optional, and an empty object does nothing:
{{"actions": [["build", "kiln"]], "settings": {{"priority": ["b3"], "list": [["bread", 20, 10]], "subscribe": [],
"note": "..."}}, "messages": [{{"to": "all", "text": "..."}}], "post": "..."}}
"""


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
    goods = "; ".join(f"{g} at {_price_text(visit, g)} (buys {T.available(visit, g, day)} today)"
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


def render(state, seat, history=()):
    """One seat's wake from the opening snapshot `state` (after `engine.open_day`). `history` holds the events of
    earlier days, for the digest and the roster."""
    day, me = state["day"], state["seat"][seat]
    hist = _history(history, day)
    sections = []

    # time
    sec = _Section("Time", BUDGET["time"])
    cost = E.compute_cost(state)
    sec.add(f"Day {day} of {state['days']}; {state['days'] - day} days left after today. Settlement score so far: "
            f"{E.score(state)}" + (f" (wealth gained {E.score(state) + cost}, minus {cost} for "
                                   f"{state.get('compute_charged', 0)} credits of thinking)" if A.on(state, "thrift") else "")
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
                    f"next effort {a['effort_next'] or a['effort']}")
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
        for v in visible:
            sec.add(trader_line(v, day), key=f"trader:{v['id']}")
        sections.append(sec)

    # the settlement's automation, for discovery and adoption: a daily rotation through the other seats
    if sw.get("policies"):
        sec = _Section("Automation in the settlement", BUDGET["catalog"])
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
    sec = _Section("Orders", BUDGET["orders"])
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
    for title, pick, oldest_first in TRIM_ORDER:          # the token ceiling, enforced in a fixed order
        sec = next((s for s in sections if s.title.startswith(title)), None)
        while sec is not None and system_tokens + count_tokens(prompt)[0] > R.WAKE_TOKENS - FRAMING_TOKENS:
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
