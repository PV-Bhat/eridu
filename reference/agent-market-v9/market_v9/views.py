"""A seat's typed view of one wake, and its pure renderer.

Every field of SeatView has exactly one renderer (a test checks the two sets are equal), so a field the engine fills
cannot be silently left out of the prompt. `None` means the channel is not part of this game; the renderer says so.
The renderer returns the prompt and, for each message body it printed, the byte span of that body. The engine marks
a message shown only from those spans in the exact stored prompt.
"""
from dataclasses import dataclass, fields

from .dungeons import Dungeon, Quote
from .outcomes import OrderChanged, OrderTerm, RequestOpened


@dataclass(frozen=True)
class MessageRow:
    msg_id: int
    sender: str
    to: tuple[str, ...]
    text: str
    reply_to: int | None
    sent_round: int


@dataclass(frozen=True)
class OutboxRow:
    msg_id: int
    to: tuple[str, ...]
    states: tuple[tuple[str, str], ...]      # (recipient, "shown in round N" / "queued" / "not delivered (reason)")


@dataclass(frozen=True)
class PostRow:
    post_id: int
    author: str
    type: str
    text: str


@dataclass(frozen=True)
class AccountView:
    free_gems: int
    locked_gems: int
    free_items: tuple[tuple[str, int], ...]
    locked_items: tuple[tuple[str, int], ...]
    gear: tuple[tuple[str, str], ...]
    receipts: tuple[str, ...]


@dataclass(frozen=True)
class MarketView:
    listings: tuple[tuple[int, str, int, int], ...]  # ID, item, quantity, lot price
    quotes: tuple[tuple[str, int], ...]             # item, current single-unit buyback


@dataclass(frozen=True)
class LedgerRow:
    seat: str
    free_gems: int
    free_items: tuple[tuple[str, int], ...]
    overdue_orders: int = 0


@dataclass(frozen=True)
class OfferRow:
    offer_id: int
    sender: str
    to: str
    give: str
    get: str
    note: str | None
    last_round: int
    order: OrderTerm | None = None

@dataclass(frozen=True)
class WorkView:
    era: int
    energy: int
    slots: int
    recipes: tuple[tuple[str, int, int, tuple[tuple[str, int], ...]], ...]
    mines: tuple[tuple[str, int, int], ...]
    targets: tuple[tuple[str, int], ...]
    dungeons: tuple[tuple[Dungeon, Quote | None], ...]

@dataclass(frozen=True)
class SeatView:
    header: tuple[str, str, int, int, int, str]       # seat, team, round, day, last round, part
    roster: tuple[tuple[str, tuple[str, ...]], ...]
    memory: str
    team_statuses: tuple[tuple[str, str], ...] | None
    global_statuses: tuple[tuple[str, str], ...] | None
    board: tuple[PostRow, ...] | None
    inbox: tuple[MessageRow, ...] | None
    outbox: tuple[OutboxRow, ...] | None
    account: AccountView
    market: MarketView
    ledger: tuple[LedgerRow, ...]
    offers: tuple[OfferRow, ...]
    work: WorkView | None = None
    digest: tuple[tuple[str, tuple[str, ...]], ...] = ()
    requests: tuple[tuple[RequestOpened, int], ...] = ()
    orders: tuple[OrderChanged, ...] = ()
    log: tuple[tuple[int, tuple[str, ...]], ...] = ()   # (round, shorthand entries), newest first


def _header(v):
    seat, team, rnd, day, last, part = v
    return [f"# {seat} ({team}): work day {day}, {part} (round {rnd} of {last})"]


def _roster(v):
    return ["Roster:"] + [f"- {team}: {', '.join(members)}" for team, members in v]


def _memory(v):
    return ["Your memory note:", v or "(empty)"]


def _statuses(title):
    def render(v):
        if v is None:
            return [f"{title}: not in this game."]
        return [f"{title}:"] + ([f"- {seat}: {text}" for seat, text in v] or ["- none set"])
    return render


def _board(v):
    if v is None:
        return ["Your team's board: not in this game."]
    return ["Your team's board:"] + ([f"- [post {p.post_id}] {p.author} ({p.type}): {p.text}" for p in v]
                                     or ["- empty"])


def _outbox(v):
    if v is None:
        return ["Your sent messages: not in this game."]
    return ["Your sent messages (delivery):"] + (
        [f"- #{m.msg_id} to {', '.join(m.to)}: " + "; ".join(f"{r} {s}" for r, s in m.states) for m in v]
        or ["- none recently"])


def _items(items):
    return ", ".join(f"{qty}x {item}" for item, qty in items) or "none"


def _account(a):
    equipped = ", ".join(f"{slot}: {name}" for slot, name in a.gear) or "none"
    return [f"Account: {a.free_gems} free gems, {a.locked_gems} locked gems",
            f"Free items: {_items(a.free_items)}", f"Locked items: {_items(a.locked_items)}",
            f"Equipped: {equipped}", "Last round's results:", *a.receipts]


def _market(m):
    return ["Shop lots:"] + ([f"- #{lid}: {qty}x {item} for {price} gems" for lid, item, qty, price in m.listings]
                             or ["- none"]) + [
        "Shop buyback per unit: " + ", ".join(f"{item} {gems} gems" for item, gems in m.quotes)]


def _ledger(rows):
    return ["Team ledger (free assets):"] + [
        f"- {r.seat}: {r.free_gems} gems, {_items(r.free_items)}"
        + (f". Overdue orders: {r.overdue_orders}." if r.overdue_orders else "") for r in rows]


def _offers(rows):
    return ["Your open offers:"] + ([
        f"- #{r.offer_id} {r.sender} to {r.to}: gives {r.give}, asks {r.get}, through round {r.last_round}"
        + (f". Order: {_term(r.order)}" if r.order else "")
        + (f". Note: {r.note}" if r.note else "") for r in rows] or ["- none"])

def _term(term):
    return f"{term.qty}x {term.item} due day {term.due_day}"


def _work(work):
    if work is None:
        return []
    lines = [f"Era {work.era}. Energy {work.energy}. Forge slots {work.slots}.",
             "Forge recipes (materials, fuel, energy and slots):"]
    lines += [f"- {item}: {_items(mats)}, {gems} gems, {slots} energy and slots"
              for item, gems, slots, mats in work.recipes]
    lines.append("Mining (units and energy per lot):")
    lines += [f"- {item}: {qty} units, {energy} energy" for item, energy, qty in work.mines]
    lines.append("Your offering targets: " + (", ".join(f"{name} ({gems} gems)" for name, gems in work.targets)
                                             or "none"))
    lines.append("Solo dungeons:")
    cheapest = min((d.energy for d, _ in work.dungeons), default=0)
    for dungeon, q in work.dungeons:
        kind = "high (one a day)" if dungeon.high else "normal"
        row = (f"- {dungeon.name} T{dungeon.tier}, {kind}: {dungeon.energy} energy, "
               f"{dungeon.escrow} gems escrow and loss")
        if q is None:
            lines.append(row + ". Equip all three armor slots to get a quote.")
            continue
        if q.wear:
            further = (f" Each further entry this round: EV {q.ev + q.wear_value:.2f} gems, no more wear."
                       if cheapest + dungeon.energy <= work.energy else "")
            lines.append(row + f". Win {q.win_chance:.1%}. First entry this round: EV {q.ev:.2f} gems, wears "
                         f"{', '.join(q.wear)} ({q.wear_value:.2f} gems).{further}")
        else:
            lines.append(row + f". Win {q.win_chance:.1%}. EV {q.ev:.2f} gems. Your kit is already worn this round.")
        for label, rolls, loot in (("Win", q.win_rolls, q.win_loot), ("Loss", q.loss_rolls, q.loss_loot)):
            lines.append(f"  {label}, {rolls} roll(s): " +
                         ", ".join(f"{atom.qty}x {atom.item} {atom.probability:.1%}" for atom in loot))
        lines.append(f"  Win gems: {q.gem_range[0]} to {q.gem_range[1]}, each integer equally likely."
                     + (f" {q.rune}: {q.rune_chance:.1%}." if q.rune else ""))
    return lines


def _digest(rows):
    return ["Your team's last round:"] + [f"- {seat}: {line}" for seat, events in rows for line in events]


def _requests(rows):
    return ["Team requests:"] + [
        f"- #{r.request_id} {r.owner} needs {remaining}/{r.qty}x {r.item} through round {r.due_round}"
        + (f" from {r.fulfiller}" if r.fulfiller else "") for r, remaining in rows]


def _orders(rows):
    return ["Your attached orders:"] + [
        f"- #{r.offer_id} {r.supplier} owes {r.buyer} {_term(r.term)}. Delivered {r.delivered}. {r.status}."
        for r in rows]

def _log(rows):
    return ["Your earlier actions (shorthand, newest first):"] + (
        [f"r{rnd}: {'; '.join(entries)}" for rnd, entries in rows] or ["- none yet"])


RENDERERS = {
    "log": _log,
    "work": _work,
    "digest": _digest,
    "requests": _requests,
    "orders": _orders,
    "account": _account,
    "market": _market,
    "ledger": _ledger,
    "offers": _offers,
    "header": _header,
    "roster": _roster,
    "memory": _memory,
    "team_statuses": _statuses("Your team's statuses"),
    "global_statuses": _statuses("Global statuses"),
    "board": _board,
    "inbox": None,           # rendered by render() itself, because it records byte spans
    "outbox": _outbox,
}
assert set(RENDERERS) == {f.name for f in fields(SeatView)}, "every SeatView field needs a renderer"


def render(view: SeatView) -> tuple[str, dict[int, tuple[int, int]]]:
    """The prompt text and {msg_id: (start, end)} byte spans of each message body in it."""
    out = bytearray()
    spans = {}

    def line(text):
        out.extend(text.encode("utf-8") + b"\n")

    for f in fields(SeatView):
        value = getattr(view, f.name)
        if f.name != "inbox":
            for text in RENDERERS[f.name](value):
                line(text)
            continue
        if value is None:
            line("Messages to you: not in this game.")
            continue
        line("Messages to you (new since your last wake):")
        if not value:
            line("- none")
        for m in value:
            head = (f"- #{m.msg_id} from {m.sender} to {', '.join(m.to)} (round {m.sent_round}"
                    + (f", reply to #{m.reply_to}" if m.reply_to else "") + "): ")
            out.extend(head.encode("utf-8"))
            start = len(out)
            out.extend(m.text.encode("utf-8"))
            spans[m.msg_id] = (start, len(out))
            out.extend(b"\n")
    return out.decode("utf-8"), spans
