"""The v9 round engine for decoded replies.

One round: each seat gets a wake (`wake`), the runner sends it, and after a successful send it calls `mark_shown`
with that same wake and a reference to the send. Then `apply_round` applies all replies and commits the round.
A message is "shown" only when its exact body is at the recorded byte span of a prompt this engine issued. Each shown
and undelivered state is an event in the round's commit (`message_shown`, `message_undelivered`), so the event log
alone proves delivery. A mark staged by `mark_shown` but lost in a crash before the commit leaves the message queued,
and it is shown again (at least once). Only committed `message_shown` events count.
"""

import copy
import hashlib
from collections import Counter
from collections.abc import Mapping
from dataclasses import dataclass, replace
from pathlib import Path

from . import economy
from .actions import (BoardDeleted, BoardPosted, DeleteIntent, Intent, MemorySet, MessageQueued, MessageShown,
                      MessageUndelivered, Refusal, Scope, Source, StatusSet, SummaryNoted, V9Config, dispatch,
                      reply_schema, rulebook)
from .journal import DAY_PARTS, Event, Journal, StaleWriter
from .outcomes import (Assets, DungeonResolved, GearChanged, GearRetired, GiftSent, JobDelivered, JobQueued,
                       ListingRefusal, OfferClosed, OfferOpened, OfferingMade, OrderChanged, OrderTerm,
                       RequestChanged, RequestOpened, ShopBought, ShopSold, WakeDispatched)
from .views import (AccountView, LedgerRow, MarketView, MessageRow, OfferRow, OutboxRow, PostRow, SeatView,
                    WorkView, render)

__all__ = ["Engine", "GameOver", "StaleWriter", "V9Config", "Wake", "dispatch", "reply_schema", "rulebook"]

STATE_FORMAT = 6
LOG_ROUNDS = 9                       # rounds of shorthand history a wake shows, before the last one


class GameOver(RuntimeError):
    """The final round is committed. No wake, mark or round follows."""


def _blank(config):
    return {"format": STATE_FORMAT, "log": {}, "statuses": {}, "memory": {}, "next_msg": {}, "messages": {}, "delivery": {},
            "next_post": {}, "posts": {}, "economy": economy.initial_state(config)}


def _sha(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


@dataclass(frozen=True)
class Wake:
    seat: str
    round: int
    prompt: str
    spans: dict


class Engine:
    def __init__(self, config: V9Config, journal_path: Path):
        if not isinstance(config, V9Config):
            raise TypeError("Use Config.v9() for the v9 round engine")
        self.config = config
        self.journal = Journal(journal_path, config)
        self.round, saved = self.journal.load()
        if (saved or self.round) and saved.get("format") != STATE_FORMAT:
            raise ValueError(f"v9 state format {saved.get('format', 1)} is not {STATE_FORMAT}; start a new journal")
        self.state = saved or _blank(config)
        self._seats = set(config.seats())
        self._issued = {}                                  # seat -> (sha256, spans) of the prompt issued this round
        self._marked = set()
        self._staged = []                                  # MessageShown events waiting for the round's commit

    # ------------------------------------------------------------------------------------------ reading
    def status(self, seat: str, scope: Scope) -> str:
        return self.state["statuses"].get(seat, {}).get(scope, "")

    def delivery(self, msg_id: int) -> dict:
        return copy.deepcopy(self.state["delivery"].get(str(msg_id), {}))

    def view(self, seat: str) -> SeatView:
        self._open()
        return self._view(seat, self.round + 1)

    def committed_view(self, seat: str) -> SeatView:
        """The seat's view of the committed state, read-only. After the game it shows the final round."""
        return self._view(seat, min(self.round + 1, self.config.last_round))

    def _view(self, seat, rnd):
        cfg, st = self.config, self.state
        team = cfg.team_of(seat)
        mates = cfg.members(team)
        rpd = cfg.rounds_per_day
        part = DAY_PARTS[(rnd - 1) % rpd] if rpd == len(DAY_PARTS) else f"round {(rnd - 1) % rpd + 1}"
        statuses = st["statuses"]
        text_channels = cfg.arm != "silent"
        team_st = tuple((m, statuses[m]["team"]) for m in mates if statuses.get(m, {}).get("team")) \
            if text_channels else None
        global_st = tuple((s, statuses[s]["global"]) for s in cfg.seats() if statuses.get(s, {}).get("global")) \
            if text_channels and cfg.global_status else None
        board = tuple(PostRow(int(pid), p["author"], p["type"], p["text"]) for pid, p in st["posts"].items()
                      if p["team"] == team) if text_channels else None
        messages = cfg.arm == "open"
        def parent_for(m):                 # C68: a parent ID the reader never saw would leak who talked to whom
            parent = st["messages"].get(str(m["reply_to"])) if m["reply_to"] is not None else None
            return m["reply_to"] if parent and (seat == parent["from"] or seat in parent["to"]) else None

        inbox = tuple(MessageRow(int(mid), m["from"], tuple(m["to"]), m["text"], parent_for(m), m["round"])
                      for mid, m in st["messages"].items()
                      if st["delivery"][mid].get(seat, {}).get("state") == "queued") if messages else None
        outbox = tuple(OutboxRow(int(mid), tuple(m["to"]), tuple((r, _say(st["delivery"][mid][r])) for r in m["to"]))
                       for mid, m in st["messages"].items()
                       if m["from"] == seat and m["round"] >= rnd - rpd) if messages else None
        txn = economy.Round(cfg, copy.deepcopy(st["economy"]), rnd)
        rows = {}
        for when, text in st.get("log", {}).get(seat, ()):
            if rnd - 1 - LOG_ROUNDS <= when < rnd - 1:
                rows.setdefault(when, []).append(text)
        log = tuple((when, tuple(rows[when])) for when in sorted(rows, reverse=True))
        return SeatView((seat, team, rnd, (rnd - 1) // rpd + 1, cfg.last_round, part), cfg.roster,
                        st["memory"].get(seat, ""), team_st, global_st, board, inbox, outbox,
                        *_economy_views(txn, seat, mates), log=log)

    def _open(self):
        if self.round >= self.config.last_round:
            raise GameOver(f"the game ended at round {self.config.last_round}")

    def wake(self, seat: str) -> Wake:
        self._open()
        prompt, spans = render(self.view(seat))
        self._issued[seat] = (_sha(prompt), dict(spans))
        return Wake(seat, self.round + 1, prompt, spans)

    # ------------------------------------------------------------------------------------------ writing
    def mark_shown(self, wake: Wake, dispatch_ref: str) -> None:
        """Stage delivery for the messages in a wake that was sent. Checks the wake and every span first. The
        `message_shown` events commit with the round."""
        self._open()
        if wake.round != self.round + 1:
            raise ValueError(f"wake for round {wake.round}, but round {self.round + 1} is open")
        if wake.seat in self._marked:
            raise ValueError(f"wake already marked for {wake.seat}")
        if not dispatch_ref:
            raise ValueError("a sent wake needs a dispatch reference")
        if self._issued.get(wake.seat) != (_sha(wake.prompt), wake.spans):
            raise ValueError(f"this prompt or its spans are not the wake this engine issued to {wake.seat}")
        data = wake.prompt.encode("utf-8")
        for mid, (start, end) in wake.spans.items():
            msg = self.state["messages"].get(str(mid))
            if msg is None or data[start:end] != msg["text"].encode("utf-8"):
                raise ValueError(f"message #{mid} is not at its recorded span in this prompt")
            if self.state["delivery"][str(mid)].get(wake.seat, {}).get("state") != "queued":
                raise ValueError(f"message #{mid} is not queued for {wake.seat}")
        digest = _sha(wake.prompt)
        self._staged += [Event(wake.round, wake.seat, Source("delivery"),
                               MessageShown(mid, wake.round, digest, dispatch_ref)) for mid in wake.spans]
        self._marked.add(wake.seat)
        del self._issued[wake.seat]

    def apply_round(self, replies: Mapping[str, object], *,
                    dispatches: Mapping[str, WakeDispatched] | None = None) -> tuple[Event, ...]:
        """Apply in keyed seat order, commit all events, and return seat outcomes."""
        self._open()
        if replies.keys() - self._seats:
            raise ValueError("A round reply must belong to a seat in the roster")
        next_round = self.round + 1
        dispatches = dispatches or {}
        if dispatches.keys() - self._seats:
            raise ValueError("A round dispatch must belong to a seat in the roster")
        st = copy.deepcopy(self.state)
        txn = economy.Round(self.config, st["economy"], next_round)
        st["economy"]["receipts"] = {}
        st["economy"]["digest"] = {}
        events = []
        for ev in sorted(self._staged, key=lambda event: txn.order.index(event.seat)):                           # deliveries of this round's wakes come first
            st["delivery"][str(ev.outcome.msg_id)][ev.seat] = {"state": "shown", "round": ev.outcome.wake_round}
            events.append(ev)
        for seat in txn.order:
            if seat not in replies:
                continue
            envelope = replies[seat]
            for source, decision in dispatch(self.config, envelope):
                outcome = decision
                if isinstance(decision, Intent):
                    outcome = decision.spec.execute(self.config, seat, decision.payload, txn)
                outcome = self._transition(st, seat, outcome, next_round)
                events.append(Event(next_round, seat, source, outcome))
                _log_entries(st, next_round, _shorthand(seat, outcome))
                receipt = _receipt(outcome)
                if receipt:
                    txn.state["receipts"].setdefault(seat, []).append(receipt)
                if isinstance(outcome, (ShopBought, ShopSold, GearChanged, OfferingMade, DungeonResolved)):
                    txn.state["digest"].setdefault(seat, []).append(receipt)
                if isinstance(outcome, RequestChanged):
                    txn.state["receipts"].setdefault(outcome.owner, []).append(receipt)
                if isinstance(outcome, GiftSent):
                    txn.state["receipts"].setdefault(outcome.to, []).append(
                        f"{seat} gave you {_bundle(outcome.give)}")
                if isinstance(outcome, OfferClosed):
                    other = outcome.to if seat == outcome.sender else outcome.sender
                    txn.state["receipts"].setdefault(other, []).append(receipt)
        if next_round >= self.config.last_round:            # no wake follows: whatever is queued was never shown
            reason = "the game ended before it was shown"
            for mid, per in st["delivery"].items():
                for seat, rec in per.items():
                    if rec["state"] == "queued":
                        rec.update(state="undelivered", reason=reason)
                        events.append(Event(next_round, seat, Source("delivery"),
                                            MessageUndelivered(int(mid), reason)))
        closed = txn.close()
        for outcome in closed:
            if isinstance(outcome, OfferClosed):
                for seat in (outcome.sender, outcome.to):
                    txn.state["receipts"].setdefault(seat, []).append(_receipt(outcome))
            if isinstance(outcome, RequestChanged):
                txn.state["receipts"].setdefault(outcome.owner, []).append(_receipt(outcome))
            if isinstance(outcome, JobDelivered):
                txn.state["digest"].setdefault(outcome.maker, []).append(_receipt(outcome))
                txn.state["receipts"].setdefault(outcome.to, []).append(_receipt(outcome))
            if isinstance(outcome, GearRetired):
                txn.state["receipts"].setdefault(outcome.owner, []).append(_receipt(outcome))
            if isinstance(outcome, OrderChanged):
                for seat in (outcome.buyer, outcome.supplier):
                    txn.state["receipts"].setdefault(seat, []).append(_receipt(outcome))
        for outcome in closed:
            _log_entries(st, next_round, _shorthand(None, outcome))
        for entries in st.get("log", {}).values():            # keep only what a later wake can show
            entries[:] = [e for e in entries if e[0] > next_round - LOG_ROUNDS - 1]
        opening = [Event(next_round, None, Source("opening"), outcome) for outcome in txn.opening_events]
        closing = [Event(next_round, None, Source("closing"), outcome) for outcome in closed]
        evidence = [Event(next_round, seat, Source("dispatch"), dispatch) for seat, dispatch in dispatches.items()]
        self.journal.commit(self.round, st, opening + evidence + events + closing)
        self.state = st
        self.round = next_round
        self._issued.clear()
        self._staged.clear()
        self._marked.clear()
        return tuple(events)

    def _transition(self, st, seat, outcome, rnd):
        cfg = self.config
        if isinstance(outcome, StatusSet):
            st["statuses"].setdefault(seat, {})[outcome.scope] = outcome.text
        elif isinstance(outcome, MemorySet):
            st["memory"][seat] = outcome.text
        elif isinstance(outcome, MessageQueued):
            if rnd >= cfg.last_round:
                return Refusal("no_later_wake")
            if outcome.reply_to is not None:
                parent = st["messages"].get(str(outcome.reply_to))
                sent = parent is not None and parent["from"] == seat and parent["round"] < rnd
                seen = parent is not None and st["delivery"][str(outcome.reply_to)].get(seat, {}).get("state") == "shown"
                if not (sent or seen):
                    return Refusal("invalid_reply_to")
            pending = {r: sum(per.get(r, {}).get("state") == "queued" for per in st["delivery"].values())
                       for r in outcome.to}
            if any(n >= cfg.inbox_cap for n in pending.values()):
                return Refusal("recipient_inbox_full")
            mid = economy.party_id(st["next_msg"], cfg.seats(), seat, outcome.to)
            st["messages"][str(mid)] = {"from": seat, "to": list(outcome.to), "text": outcome.text,
                                        "reply_to": outcome.reply_to, "round": rnd}
            st["delivery"][str(mid)] = {r: {"state": "queued"} for r in outcome.to}
            return replace(outcome, msg_id=mid)
        elif isinstance(outcome, BoardPosted):
            if sum(p["author"] == seat for p in st["posts"].values()) >= cfg.board_max_live:
                return Refusal("board_full")
            team = cfg.team_of(seat)
            teams = tuple(name for name, _ in cfg.roster)
            pid = economy.scoped_id(st["next_post"], teams.index(team), len(teams))
            st["posts"][str(pid)] = {"author": seat, "team": team, "type": outcome.type,
                                     "text": outcome.text, "round": rnd}
            return BoardPosted(outcome.type, outcome.text, outcome.audience, pid)
        elif isinstance(outcome, DeleteIntent):
            post = st["posts"].get(str(outcome.post_id))
            if post is None or post["author"] != seat:
                return Refusal("not_your_post")
            del st["posts"][str(outcome.post_id)]
            return BoardDeleted(outcome.post_id)
        elif not isinstance(outcome, (Refusal, SummaryNoted, ShopBought, ShopSold, GiftSent, OfferOpened, OfferClosed,
                                      JobQueued, GearChanged, OfferingMade, RequestOpened, RequestChanged, DungeonResolved)):
            raise TypeError(f"no transition for {type(outcome).__name__}")
        return outcome


def _qty(n):
    return f"{n} " if n > 1 else ""


def _short_bundle(assets):
    parts = [f"{qty} {name}" if qty > 1 else name for name, qty in _positive(assets.items)]
    if assets.gems:
        parts.insert(0, f"{assets.gems}g")
    return "+".join(parts) or "nothing"


def _shorthand(seat, outcome):
    """[(seat, entry)]: the compact history line(s) an outcome writes. The legend is in actions.manual."""
    if isinstance(outcome, ListingRefusal):
        return [(seat, f"!{outcome.code}#{outcome.listing_id}")]
    if isinstance(outcome, Refusal):
        return [(seat, f"!{outcome.code}")]
    if isinstance(outcome, ShopBought):
        return [(seat, f"buy {_qty(outcome.qty)}{outcome.item} -{outcome.gems}g")]
    if isinstance(outcome, ShopSold):
        worn = " (worn)" if outcome.slot else ""
        return [(seat, f"sell {_qty(outcome.qty)}{outcome.item}{worn} +{outcome.gems}g")]
    if isinstance(outcome, GiftSent):
        bundle = _short_bundle(outcome.give)
        return [(seat, f"give {bundle}>{outcome.to}"), (outcome.to, f"got {bundle}<{seat}")]
    if isinstance(outcome, OfferOpened):
        return [(seat, f"offer#{outcome.offer_id}>{outcome.to} {_short_bundle(outcome.give)} for "
                       f"{_short_bundle(outcome.get)}")]
    if isinstance(outcome, OfferClosed):
        return [(who, f"offer#{outcome.offer_id} {outcome.status}") for who in (outcome.sender, outcome.to)]
    if isinstance(outcome, JobQueued):
        qty = f"{outcome.qty} " if outcome.qty > 1 else ""
        target = "" if outcome.to == seat else f">{outcome.to}"
        return [(seat, f"{outcome.kind} {qty}{outcome.item}{target}")]
    if isinstance(outcome, JobDelivered):
        if outcome.to == outcome.maker:
            return []
        qty = f"{outcome.qty} " if outcome.qty > 1 else ""
        return [(outcome.to, f"got {qty}{outcome.item}<{outcome.maker}")]
    if isinstance(outcome, GearChanged):
        verb = "equip" if outcome.equipped else "unequip"
        return [(seat, f"{verb} {outcome.item}")]
    if isinstance(outcome, OfferingMade):
        final = " (final)" if outcome.automatic else ""
        return [(outcome.owner, f"offered {outcome.target} +{outcome.gems}g{final}")]
    if isinstance(outcome, RequestOpened):
        return [(seat, f"request#{outcome.request_id} {outcome.qty} {outcome.item}")]
    if isinstance(outcome, RequestChanged):
        if outcome.status == "expired":
            return [(outcome.owner, f"request#{outcome.request_id} expired")]
        if seat is None:
            return []
        return [(seat, f"fulfil#{outcome.request_id}>{outcome.owner} {outcome.qty} {outcome.item}"),
                (outcome.owner, f"got {outcome.qty} {outcome.item}<{seat} (request#{outcome.request_id})")]
    if isinstance(outcome, DungeonResolved):
        result = "W" if outcome.won else "L"
        return [(seat, f"{outcome.quote.dungeon.name} {result} net{outcome.net:+.0f}g")]
    if isinstance(outcome, MessageQueued):
        audience = "team" if outcome.team_alias else ",".join(outcome.to)
        return [(seat, f"msg>{audience}")]
    if isinstance(outcome, BoardPosted):
        return [(seat, f"post {outcome.type}#{outcome.post_id}")]
    if isinstance(outcome, BoardDeleted):
        return [(seat, f"unpost#{outcome.post_id}")]
    if isinstance(outcome, StatusSet):
        return [(seat, f"status {outcome.scope}")]
    return []


def _log_entries(st, rnd, pairs):
    log = st.setdefault("log", {})
    for who, text in pairs:
        log.setdefault(who, []).append([rnd, text])


def _say(rec):
    if rec["state"] == "shown":
        return f"shown in round {rec['round']}"
    if rec["state"] == "undelivered":
        return f"not delivered ({rec['reason']})"
    return "queued for its next wake"

def _positive(items):
    return tuple((name, qty) for name, qty in sorted(items.items()) if qty > 0)


def _bundle(assets):
    parts = [f"{qty}x {name}" for name, qty in _positive(assets.items)]
    if assets.gems:
        parts.insert(0, f"{assets.gems} gems")
    return ", ".join(parts) or "nothing"


def _economy_views(txn, seat, mates):
    state = txn.state
    free, locked = txn.free(seat), txn.locked(seat)
    gear = state["accounts"][seat]["gear"]
    account = AccountView(free.gems, locked.gems, _positive(free.items), _positive(locked.items),
                          tuple((slot, piece["item"]) for slot, piece in sorted(gear.items())),
                          tuple(state["receipts"].get(seat, ())))
    prices = state["prices"]
    market = MarketView(tuple((int(lid), lot["item"], lot["qty"], economy.lot_price(prices, lot))
                              for lid, lot in state["listings"].items()
                              if lot["day"] == txn.day and "sold_round" not in lot),
                        tuple((n, economy.buyback(n, 1, p)) for n, p in prices.items()))
    overdue = Counter(order["supplier"] for order in state["orders"].values() if order["status"] == "overdue")
    ledger = tuple(LedgerRow(other, assets.gems, _positive(assets.items), overdue[other])
                   for other in mates if other != seat for assets in (txn.free(other),))
    offers = tuple(OfferRow(o["offer_id"], o["sender"], o["to"], _bundle(Assets(**o["give"])),
                            _bundle(Assets(**o["get"])), o["note"], o["last_round"],
                            OrderTerm(**o["order"]) if o["order"] else None)
                   for o in state["offers"].values() if seat in (o["sender"], o["to"]))
    actor = state["accounts"][seat]
    recipes = tuple((item, economy.BASE.forge_fuel[txn.catalog[item].tier],
                     economy.BASE.forge_slot_cost[txn.catalog[item].tier], _positive(economy.RECIPES[item]))
                    for item in economy.CRAFTABLES)
    mines = tuple((item, energy, qty) for item, (energy, qty) in economy.mine_options().items())
    work = WorkView(txn.era + 1, actor["energy"], actor["job_slots"], recipes, mines,
                    tuple((name, txn.offering_value(name)) for name in actor["targets"]),
                    tuple((dungeon, txn.dungeon_quote(seat, dungeon)) for dungeon in txn.dungeons))
    digest = tuple((name, tuple(state["digest"][name])) for name in mates if name in state["digest"])
    requests = tuple((RequestOpened(**{k: v for k, v in r.items() if k != "remaining"}), r["remaining"])
                     for r in state["requests"].values() if r["owner"] in mates)
    orders = tuple(OrderChanged(**{**o, "term": OrderTerm(**o["term"])}) for o in state["orders"].values()
                   if seat in (o["buyer"], o["supplier"]) and o["status"] in ("open", "overdue"))
    return account, market, ledger, offers, work, digest, requests, orders


def _receipt(outcome):
    if isinstance(outcome, ListingRefusal):
        buyer = f" to {outcome.buyer}" if outcome.buyer else ""
        return f"Listing #{outcome.listing_id}: {outcome.code}{buyer}"
    if isinstance(outcome, Refusal):
        return f"Refused: {outcome.code}"
    if isinstance(outcome, ShopBought):
        return f"Bought {outcome.qty}x {outcome.item} from listing #{outcome.listing_id} for {outcome.gems} gems"
    if isinstance(outcome, ShopSold):
        return f"Sold {outcome.qty}x {outcome.item} for {outcome.gems} gems"
    if isinstance(outcome, GiftSent):
        return f"Gave {_bundle(outcome.give)} to {outcome.to}"
    if isinstance(outcome, OfferOpened):
        return f"Offer #{outcome.offer_id} queued for {outcome.to}. Your offered assets are locked"
    if isinstance(outcome, OfferClosed):
        return f"Offer #{outcome.offer_id} {outcome.status}"
    if isinstance(outcome, JobQueued):
        return f"Queued {outcome.kind} #{outcome.job_id}: {outcome.qty}x {outcome.item} for {outcome.to}"
    if isinstance(outcome, JobDelivered):
        return f"Delivered {outcome.qty}x {outcome.item} to {outcome.to} at round close"
    if isinstance(outcome, GearChanged):
        verb = "Equipped" if outcome.equipped else "Unequipped"
        return f"{verb} {outcome.item} in {outcome.slot}"
    if isinstance(outcome, GearRetired):
        return f"Wore out {outcome.item}"
    if isinstance(outcome, OfferingMade):
        return f"Offered {outcome.target} for {outcome.gems} gems"
    if isinstance(outcome, OrderChanged):
        return f"Order #{outcome.offer_id} {outcome.status}. Delivered {outcome.delivered}/{outcome.term.qty}."
    if isinstance(outcome, RequestOpened):
        return f"Request #{outcome.request_id} posted to your team"
    if isinstance(outcome, RequestChanged):
        return f"Request #{outcome.request_id} {outcome.status}. {outcome.remaining} remaining."
    if isinstance(outcome, DungeonResolved):
        verb = "Won" if outcome.won else "Lost"
        return (f"{verb} {outcome.quote.dungeon.name}. Loot {_bundle(Assets(outcome.gems, outcome.items))}."
                f" Cash loss {outcome.loss}. Net {outcome.net:.2f}, EV {outcome.quote.ev:.2f}.")
    return None
