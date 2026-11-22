"""Validate v9 replies and describe the actions the engine accepts."""

import json
from dataclasses import dataclass
from typing import Callable, ClassVar, Literal

from ..catalog import GEAR_SLOTS
from . import economy
from .outcomes import Assets, OrderTerm, Refusal

Scope = Literal["team", "global"]
Arm = Literal["open", "no-dm", "silent"]
STATUS_CHARS = 120
MESSAGE_CHARS = 350
POST_CHARS = 280
MEMORY_CHARS = 2000
SUMMARY_CHARS = 600
MAX_TO = 3
POST_TYPES = ("need", "offer", "plan", "note")


@dataclass(frozen=True)
class V9Config:
    roster: tuple[tuple[str, tuple[str, ...]], ...] = (
        ("Team A", ("Fox", "Lynx", "Otter", "Heron", "Wolf")),
        ("Team B", ("Koala", "Panda", "Tiger", "Seal", "Owl")),
    )
    seed: int = 1
    global_status: bool = True
    arm: Arm = "open"
    n_days: int = 20
    rounds_per_day: int = 3
    inbox_cap: int = 8                 # pending messages one recipient may hold for its next wake
    enchanting: bool = True
    board_max_live: int = 3            # live board posts per seat
    models: tuple[str, ...] = ()       # one model per team, in roster order; empty for mock and bot games

    def __post_init__(self):
        roster = tuple((team, tuple(seats)) for team, seats in self.roster)
        teams = [team for team, _ in roster]
        seats = [seat for _, members in roster for seat in members]
        if len(teams) != 2 or len(set(teams)) != 2 or any(not members for _, members in roster):
            raise ValueError("v9 needs two distinct teams with at least one seat each")
        if len(set(seats)) != len(seats) or any(not seat for seat in seats):
            raise ValueError("v9 seat names must be nonempty and unique")
        if "team" in seats:
            raise ValueError('v9 seat names must not be "team", the message alias')
        if self.arm not in ("open", "no-dm", "silent"):
            raise ValueError(f"unknown v9 arm {self.arm!r}")
        if type(self.seed) is not int:
            raise ValueError('v9 seed must be an integer')
        if type(self.enchanting) is not bool:
            raise ValueError("v9 enchanting must be a boolean")
        limits = (self.n_days, self.rounds_per_day, self.inbox_cap, self.board_max_live)
        if any(type(n) is not int or n < 1 for n in limits):
            raise ValueError("v9 day, round, inbox and board limits must be positive integers")
        models = tuple(self.models)
        if models and (len(models) != len(roster) or any(not isinstance(m, str) or not m.strip() or " " in m
                                                         for m in models)):
            raise ValueError("v9 models: one nonempty model name per team, without spaces")
        object.__setattr__(self, "roster", roster)
        object.__setattr__(self, "models", models)

    @property
    def last_round(self):
        return self.n_days * self.rounds_per_day

    def team_of(self, seat):
        return next(team for team, members in self.roster if seat in members)

    def members(self, team):
        return next(members for name, members in self.roster if name == team)

    def seats(self):
        return tuple(seat for _, members in self.roster for seat in members)

    def model_of(self, seat):
        return self.models[[team for team, _ in self.roster].index(self.team_of(seat))] if self.models else None


@dataclass(frozen=True)
class Source:
    field: str
    index: int | None = None


@dataclass(frozen=True)
class StatusIntent:
    scope: Scope
    text: str


@dataclass(frozen=True)
class StatusSet:
    event_type: ClassVar[str] = "status_set"
    scope: Scope
    text: str
    audience: tuple[str, ...]


@dataclass(frozen=True)
class MessageIntent:
    to: str | tuple[str, ...]
    text: str
    reply_to: int | None


@dataclass(frozen=True)
class MessageQueued:
    """Accepted and queued for each recipient's next wake. The engine fills `msg_id` and checks capacity."""
    event_type: ClassVar[str] = "message_queued"
    to: tuple[str, ...]
    text: str
    reply_to: int | None
    msg_id: int = 0
    team_alias: bool | None = None


@dataclass(frozen=True)
class PostIntent:
    type: str
    text: str


@dataclass(frozen=True)
class BoardPosted:
    event_type: ClassVar[str] = "board_posted"
    type: str
    text: str
    audience: tuple[str, ...]
    post_id: int = 0


@dataclass(frozen=True)
class DeleteIntent:
    post_id: int


@dataclass(frozen=True)
class BoardDeleted:
    event_type: ClassVar[str] = "board_deleted"
    post_id: int


@dataclass(frozen=True)
class MessageShown:
    """A recipient's sent wake held the message body. Delivery records are private: projections drop the payload."""
    event_type: ClassVar[str] = "message_shown"
    msg_id: int
    wake_round: int
    prompt_sha256: str
    dispatch_ref: str


@dataclass(frozen=True)
class MessageUndelivered:
    event_type: ClassVar[str] = "message_undelivered"
    msg_id: int
    reason: str


@dataclass(frozen=True)
class MemorySet:
    event_type: ClassVar[str] = "memory_set"
    text: str


@dataclass(frozen=True)
class SummaryNoted:
    event_type: ClassVar[str] = "summary_noted"
    text: str


@dataclass(frozen=True)
class ActionSpec:
    fields: Callable[[V9Config], dict]
    validate: Callable[[V9Config, dict], object]
    execute: Callable[[V9Config, str, object, economy.Round], object]
    rules: Callable[[V9Config], str]
    example: dict | Callable[[V9Config, str], dict]
    enabled: Callable[[V9Config], bool] = lambda config: True
    optional: frozenset[str] = frozenset()


@dataclass(frozen=True)
class Intent:
    spec: ActionSpec
    payload: object


def _one_line(text, limit):
    return isinstance(text, str) and len(text) <= limit and (not text or text.splitlines() == [text])


# ---------------------------------------------------------------------------------------------- status
def _status_fields(config):
    return {
        "scope": {"enum": ["team", "global"] if config.global_status else ["team"]},
        "text": {"type": "string", "maxLength": STATUS_CHARS,
                 "not": {"pattern": r"[\r\n\v\f\x1c-\x1e\x85  ]"}},
    }


def _utf8_text(value):
    if not isinstance(value, str):
        return False
    try:
        value.encode("utf-8")
    except UnicodeEncodeError:
        return False
    return True


def _validate_status(config, action):
    scope, text = action["scope"], action["text"]
    if scope not in _status_fields(config)["scope"]["enum"]:
        return Refusal("invalid_scope")
    if not _one_line(text, STATUS_CHARS) or not _utf8_text(text):
        return Refusal("invalid_status_text")
    return StatusIntent(scope, text)


def _set_status(config, seat, intent, round_):
    audience = config.seats() if intent.scope == "global" else config.members(config.team_of(seat))
    return StatusSet(intent.scope, intent.text, audience)


def _status_rules(config):
    audience = " Team status reaches your team."
    if config.global_status:
        audience += " Global status reaches both teams."
    return (f"[status.set] Set one current line of up to {STATUS_CHARS} characters per scope."
            f"{audience} Use empty text to clear it.")


# ---------------------------------------------------------------------------------------------- messages
def _message_fields(config):
    return {"to": {"oneOf": [{"type": "string"},
                             {"type": "array", "items": {"type": "string"}, "minItems": 1, "maxItems": MAX_TO}]},
            "text": {"type": "string", "minLength": 1, "maxLength": MESSAGE_CHARS},
            "reply_to": {"type": ["integer", "null"]}}


def _validate_message(config, action):
    to, text, reply_to = action["to"], action["text"], action["reply_to"]
    if not _utf8_text(text) or not text.strip() or len(text) > MESSAGE_CHARS:
        return Refusal("invalid_message_text")
    if reply_to is not None and (not isinstance(reply_to, int) or isinstance(reply_to, bool) or reply_to < 1):
        return Refusal("invalid_reply_to")
    if to == "team":
        return MessageIntent("team", text, reply_to)
    if isinstance(to, str):              # one name: models write it bare (GPT-6.1 Terra test 2)
        to = [to]
    if (not isinstance(to, list) or not 1 <= len(to) <= MAX_TO or not all(isinstance(n, str) for n in to)
            or len(set(to)) != len(to)):
        return Refusal("invalid_recipients")
    return MessageIntent(tuple(to), text, reply_to)


def _queue_message(config, seat, intent, round_):
    if intent.to == "team":
        to = tuple(m for m in config.members(config.team_of(seat)) if m != seat)
        if not to:
            return Refusal("no_teammates")
    else:
        if seat in intent.to or any(n not in config.seats() for n in intent.to):
            return Refusal("invalid_recipients")
        to = intent.to
    return MessageQueued(to, intent.text, intent.reply_to, team_alias=intent.to == "team")


def _message_rules(config):
    return (f'[message.send] Send up to {MESSAGE_CHARS} characters to "team" (all your teammates), to one name, '
            f'or to a list of up to {MAX_TO} names on either team. Each recipient sees it in its next wake, unless that wake is past '
            f'the end of the game or its inbox already holds {config.inbox_cap} unread messages; then the whole send '
            f'is refused. Your next wake reports, for each recipient, whether the message was shown to it. '
            f'"reply_to" is the number of a message you sent or received, or null.')


# ---------------------------------------------------------------------------------------------- the team board
def _post_fields(config):
    return {"type": {"enum": list(POST_TYPES)}, "text": {"type": "string", "minLength": 1, "maxLength": POST_CHARS}}


def _validate_post(config, action):
    text = action["text"]
    if action["type"] not in POST_TYPES:
        return Refusal("invalid_post_type")
    if not _utf8_text(text) or not text.strip() or len(text) > POST_CHARS:
        return Refusal("invalid_post_text")
    return PostIntent(action["type"], text)


def _post(config, seat, intent, round_):
    return BoardPosted(intent.type, intent.text, config.members(config.team_of(seat)))


def _delete_fields(config):
    return {"post_id": {"type": "integer", "minimum": 1}}


def _validate_delete(config, action):
    pid = action["post_id"]
    if not isinstance(pid, int) or isinstance(pid, bool) or pid < 1:
        return Refusal("invalid_post_id")
    return DeleteIntent(pid)


def _board_rules(config):
    return (f"[board.post] Post up to {POST_CHARS} characters on your team's board, typed "
            f"{', '.join(POST_TYPES)}. Only your team sees it, from the next wake on. Each agent keeps at most "
            f"{config.board_max_live} live posts. [board.delete] Remove one of your own posts by its number.")


POSITIVE = {"type": "integer", "minimum": 1}
NOTE_CHARS = 200


def _asset_fields(config):
    return {
        "type": "object",
        "properties": {
            "gems": {"type": "integer", "minimum": 0},
            "items": {"type": "object", "propertyNames": {"enum": list(economy.catalog(config))},
                      "additionalProperties": POSITIVE},
        },
        "required": ["gems", "items"],
        "additionalProperties": False,
    }


def _parse_assets(config, value):
    if not isinstance(value, dict) or value.keys() != {"gems", "items"}:
        return None
    gems, items = value["gems"], value["items"]
    if (type(gems) is not int or gems < 0 or not isinstance(items, dict)
            or any(name not in economy.catalog(config) or type(qty) is not int or qty < 1 for name, qty in items.items())):
        return None
    return Assets(gems, dict(items))


def _trade_fields(config, propose):
    fields = {"to": {"enum": list(config.seats())}, "give": _asset_fields(config)}
    if propose:
        fields["get"] = _asset_fields(config)
        fields["note"] = {"type": ["string", "null"], "maxLength": NOTE_CHARS} if config.arm == "open" else {
            "type": "null"}
        fields["order"] = {"type": ["object", "null"], "properties": {
            "item": {"enum": list(economy.catalog(config))}, "qty": POSITIVE, "due_day": POSITIVE},
            "required": ["item", "qty", "due_day"], "additionalProperties": False}
    return fields


def _validate_trade(config, action):
    to = action["to"]
    if to not in config.seats():
        return Refusal("invalid_counterparty")
    give = _parse_assets(config, action["give"])
    propose = action["op"] == "propose"
    get = _parse_assets(config, action["get"]) if propose else Assets(0, {})
    if give is None or get is None:
        return Refusal("invalid_assets")
    if not (give.gems or give.items or get.gems or get.items):
        return Refusal("empty_transfer")
    note = action.get("note")
    if note is not None:
        if config.arm != "open" or not _utf8_text(note) or len(note) > NOTE_CHARS:
            return Refusal("invalid_offer_note")
    order = action.get("order")
    if order is not None:
        if (not isinstance(order, dict) or order.keys() != {"item", "qty", "due_day"}
                or not _known(order["item"], economy.catalog(config))
                or type(order["qty"]) is not int or not 1 <= order["qty"] <= economy.BASE.order_max_qty
                or type(order["due_day"]) is not int or not 1 <= order["due_day"] <= config.n_days):
            return Refusal("invalid_order")
        if bool(give.items or give.gems) == bool(get.items or get.gems):
            return Refusal("order_requires_prepayment")
        order = OrderTerm(**order)
    return economy.TradeIntent(to, give, get, note, order)


def _validate_id(action, key):
    value = action[key]
    if type(value) is not int or value < 1:
        return Refusal(f"invalid_{key}")
    return value


def _validate_sale(config, action):
    name, qty = action["item"], action["qty"]
    if not isinstance(name, str) or name not in economy.catalog(config):
        return Refusal("unknown_item")
    if type(qty) is not int or qty < 1 or (qty != 1 and name not in economy.MATERIALS):
        return Refusal("invalid_quantity")
    return name, qty


def _validate_slot(config, action):
    slot = action["slot"]
    return slot if slot in GEAR_SLOTS else Refusal("invalid_gear_slot")


def _trade_example(config, seat, propose=False):
    to = next(n for n in config.seats() if n != seat)
    example = {"to": to, "give": {"gems": 1, "items": {}}}
    if propose:
        example.update(get={"gems": 0, "items": {"Copper Ore": 1}}, note=None)
    return example


def _offer_response(op, description):
    return ActionSpec(lambda cfg: {"offer_id": POSITIVE},
                      lambda cfg, action: _validate_id(action, "offer_id"),
                      lambda cfg, seat, oid, txn: txn.respond(seat, (op, oid)),
                      lambda cfg: f"[trade.{op}] {description} Use an offer from the opening wake.", {"offer_id": 1})

def _known(name, choices):
    return isinstance(name, str) and name in choices


def _enum(values):
    return {"enum": list(values)}


def _job_fields(config, op):
    choices = {"craft": economy.CRAFTABLES, "mine": economy.mine_options(), "enchant": economy.WEAPON_IDS}
    fields = {"item": _enum(choices[op]), "deliver_to": _enum(config.seats())}
    if op == "mine":
        fields["qty"] = POSITIVE
    if op == "enchant":
        fields["rune"] = _enum(economy.RUNES)
    return fields


def _validate_job(config, action):
    op = action["op"]
    fields = _job_fields(config, op)
    if not _known(action["item"], fields["item"]["enum"]) or action["deliver_to"] not in config.seats():
        return Refusal("invalid_job")
    job = action["item"], action["deliver_to"]
    if op == "craft":
        return job
    if op == "mine":
        qty = _validate_id(action, "qty")
        return qty if isinstance(qty, Refusal) else (*job, qty)
    rune = action["rune"]
    return (*job, rune) if _known(rune, economy.RUNES) else Refusal("invalid_rune")


def _equip_fields(config):
    return {"item": _enum(name for name, item in economy.catalog(config).items() if item.slot in GEAR_SLOTS)}


def _validate_equipment(config, action):
    item = action["item"]
    return item if _known(item, _equip_fields(config)["item"]["enum"]) else Refusal("invalid_gear_item")


def _validate_target(config, action):
    target = action["target"]
    return target if _known(target, economy.SET_PIECES) else Refusal("invalid_target")


def _request_fields(config):
    return {"item": _enum(economy.catalog(config)), "qty": POSITIVE, "due_round": POSITIVE,
            "fulfiller": _enum((*config.seats(), None))}


def _validate_request(config, action):
    item, qty, due = action["item"], action["qty"], action["due_round"]
    fulfiller = action.get("fulfiller")
    if (not _known(item, economy.catalog(config)) or type(qty) is not int
            or not 1 <= qty <= economy.BASE.order_max_qty or type(due) is not int
            or fulfiller not in (*config.seats(), None)):
        return Refusal("invalid_request")
    return item, qty, fulfiller, due


def _validate_fulfil(config, action):
    ident, qty = (_validate_id(action, field) for field in ("request_id", "qty"))
    if isinstance(ident, Refusal) or isinstance(qty, Refusal) or action["to"] not in config.seats():
        return Refusal("invalid_fulfil")
    return ident, action["to"], qty


DUNGEONS = tuple(dict.fromkeys(name for row in economy.BASE.dungeon_board for name, _ in row))


def _validate_entry(config, action):
    name = action["dungeon"]
    return name if _known(name, DUNGEONS) else Refusal("invalid_dungeon")


def _work_spec(fields, validate, apply, rule, example, **options):
    return ActionSpec(fields, validate, lambda cfg, seat, intent, txn: apply(txn, seat, intent),
                      lambda cfg: rule, example, **options)


def _job_spec(op, apply, item, rule, **defaults):
    return _work_spec(lambda cfg: _job_fields(cfg, op), _validate_job, apply, rule,
                      lambda cfg, seat: {"item": item, "deliver_to": seat, **defaults})

REGISTRY = {
    "status": {"set": ActionSpec(_status_fields, _validate_status, _set_status, _status_rules,
                                 {"scope": "team", "text": "<text>"},
                                 lambda config: config.arm != "silent")},
    "message": {"send": ActionSpec(_message_fields, _validate_message, _queue_message, _message_rules,
                                   {"to": "team", "text": "<text>", "reply_to": None},
                                   lambda config: config.arm == "open")},
    "board": {"post": ActionSpec(_post_fields, _validate_post, _post, _board_rules,
                                 {"type": "note", "text": "<text>"}, lambda config: config.arm != "silent"),
              "delete": ActionSpec(_delete_fields, _validate_delete, lambda config, seat, i, txn: i,
                                   lambda config: "", {"post_id": 1}, lambda config: config.arm != "silent")},
    "shop": {
        "buy": ActionSpec(lambda cfg: {"listing_id": POSITIVE},
                          lambda cfg, act: _validate_id(act, "listing_id"),
                          lambda cfg, seat, lid, txn: txn.buy(seat, lid),
                          lambda cfg: "[shop.buy] Buy the whole lot at the current price with free gems. "
                          "The first eligible buyer in seeded apply order wins.", {"listing_id": 1}),
        "sell": ActionSpec(lambda cfg: {"item": {"enum": list(economy.catalog(cfg))}, "qty": POSITIVE},
                           _validate_sale, lambda cfg, seat, sale, txn: txn.sell(seat, sale),
                           lambda cfg: "[shop.sell] Sell free holdings. Only materials can be sold as a stack.",
                           {"item": "Copper Ore", "qty": 1}),
        "sell_gear": ActionSpec(lambda cfg: {"slot": {"enum": list(GEAR_SLOTS)}}, _validate_slot,
                                lambda cfg, seat, slot, txn: txn.sell_gear(seat, slot),
                                lambda cfg: "[shop.sell_gear] Sell and scrap an unspent equipped piece.",
                                {"slot": "Head"}),
    },
    "trade": {
        "give": ActionSpec(lambda cfg: _trade_fields(cfg, False), _validate_trade,
                           lambda cfg, seat, trade, txn: txn.give(seat, trade),
                           lambda cfg: "[trade.give] Give free assets to another seat immediately.",
                           _trade_example),
        "propose": ActionSpec(lambda cfg: _trade_fields(cfg, True), _validate_trade,
                              lambda cfg, seat, trade, txn: txn.propose(seat, trade),
                              lambda cfg: "[trade.propose] Offer a swap to another seat. Your offered assets lock "
                              "until fill, cancellation, rejection or expiry. The terms appear in each party's "
                              "next wake. The offer stays open through the last round it lists. A one-sided "
                              "prepayment may attach order {item, qty, due_day}. Transfers from supplier to buyer "
                              "credit at most one order per handoff. The oldest order that matches wins."
                              + (f" Use null or a private note up to {NOTE_CHARS} characters." if cfg.arm == "open" else
                                 " Use null for the note."),
                              lambda cfg, seat: _trade_example(cfg, seat, True), optional=frozenset({"order"})),
        "accept": _offer_response("accept", "Fill an offer addressed to you using your free assets."),
        "reject": _offer_response("reject", "Decline an offer addressed to you."),
        "cancel": _offer_response("cancel", "Withdraw an offer you made."),
    },
    "forge": {
        "craft": _job_spec("craft", economy.Round.craft, "Copper Helmet",
                           "[forge.craft] Spend the listed recipe, fuel, energy and forge slots. Deliver at round close."),
        "mine": _job_spec("mine", economy.Round.mine, "Copper Ore",
                          "[forge.mine] Queue the listed mining lots. Deep mining uses the whole forge for the round "
                          "and is available once every two days. Deliver at round close.", qty=1),
        "enchant": _work_spec(lambda cfg: _job_fields(cfg, "enchant"), _validate_job, economy.Round.enchant,
                              "[forge.enchant] Spend a plain weapon, one rune, one energy and one slot. The weapon "
                              "gains Might and arrives at round close.",
                              lambda cfg, seat: {"item": economy.WEAPON_IDS[0], "rune": "Rune T1", "deliver_to": seat},
                              enabled=lambda cfg: cfg.enchanting),
    },
    "gear": {
        "equip": _work_spec(_equip_fields, _validate_equipment, economy.Round.equip,
                            "[gear.equip] Equip a free piece in its slot. An unused replacement returns to stock. "
                            "A spent replacement wears out immediately.", {"item": "Copper Helmet"}),
        "unequip": _work_spec(lambda cfg: {"slot": _enum(GEAR_SLOTS)}, _validate_slot, economy.Round.unequip,
                              "[gear.unequip] Return an unspent equipped piece to your stock.", {"slot": "Head"}),
    },
    "offering": {
        "redeem": _work_spec(lambda cfg: {"target": _enum(economy.SET_PIECES)}, _validate_target, economy.Round.offer_set,
                             "[offering.redeem] Offer an assigned set of three free pieces. Spend one energy. "
                             "You may offer one set per day. After locks release, the game offers complete "
                             "remaining targets at the final close.", {"target": "Copper"}),
    },
    "request": {
        "post": _work_spec(_request_fields, _validate_request, economy.Round.request,
                           "[request.post] Ask your team for an exact item and quantity through a future round. "
                           "You may name a teammate as the fulfiller.",
                           {"item": "Copper Ore", "qty": 2, "due_round": 2, "fulfiller": None},
                           optional=frozenset({"fulfiller"})),
        "fulfil": _work_spec(lambda cfg: {"request_id": POSITIVE, "to": _enum(cfg.seats()), "qty": POSITIVE},
                             _validate_fulfil, economy.Round.fulfil,
                             "[request.fulfil] Deliver free items to the requester. Use a request from your opening "
                             "wake and stay within its remaining quantity.",
                             lambda cfg, seat: {"request_id": 1, "to": next(n for n in cfg.seats() if n != seat), "qty": 1}),
    },
    "dungeon": {
        "enter": _work_spec(lambda cfg: {"dungeon": _enum(DUNGEONS)}, _validate_entry, economy.Round.enter,
                            "[dungeon.enter] Enter alone with Head, Body and Legs equipped. Reserve the full listed "
                            "cash loss. A win returns it. Any entry spends energy and commits unused kit to wear at "
                            "round close. Wear is charged once per round: a further entry in the same round wears "
                            "nothing more. You may enter one high dungeon per day.", {"dungeon": "Copper Mines"}),
    },}

# Reply fields next to "actions". Each one gets its own result.
ENVELOPE = {
    "memory": (MEMORY_CHARS, MemorySet,
               f'"memory": your complete replacement note, up to {MEMORY_CHARS} characters. It is shown to you '
               f'in every later wake. Leave it out to keep the old note.'),
    "action_summary": (SUMMARY_CHARS, SummaryNoted,
                       f'"action_summary": up to {SUMMARY_CHARS} characters on what you chose and why. It is logged; '
                       f'no agent sees it.'),
}


def _enabled(config):
    return {(kind, op): spec for kind, ops in REGISTRY.items() for op, spec in ops.items() if spec.enabled(config)}


def reply_schema(config: V9Config) -> dict:
    variants = []
    for (kind, op), spec in _enabled(config).items():
        properties = {"kind": {"const": kind}, "op": {"const": op}, **spec.fields(config)}
        variants.append({"type": "object", "properties": properties,
                         "required": [field for field in properties if field not in spec.optional], "additionalProperties": False})
    props = {"actions": {"type": "array", "items": {"oneOf": variants}}}
    props.update({name: {"type": "string", "maxLength": limit} for name, (limit, _, _) in ENVELOPE.items()})
    return {"type": "object", "properties": props, "required": ["actions"], "additionalProperties": False}


def _days(days):
    if len(days) == 1:
        return f"day {days[0]}"
    return "days " + ", ".join(map(str, days[:-1])) + f" and {days[-1]}"


def _tiers(costs):
    names = {"C": "Common", "R": "Rare", "E": "Epic", "L": "Legendary"}
    return ", ".join(f"{names[tier]} {cost}" for tier, cost in costs.items())


LOG_ROUNDS = 9                       # the wake's shorthand history; equals market.v9.LOG_ROUNDS (tested)


def manual(config: V9Config, seat: str) -> list[str]:
    """The game in brief: the objective, time, energy, eras, offerings and prices. Every number comes from the
    constants the engine uses (tests/test_v9_golden.py checks them against play)."""
    from .journal import DAY_PARTS

    base = economy.BASE
    team = config.team_of(seat)
    other = next(name for name, _ in config.roster if name != team)
    sizes = {name: len(members) for name, members in config.roster}
    rpd = config.rounds_per_day
    parts = f" ({', '.join(DAY_PARTS)})" if rpd == len(DAY_PARTS) else ""
    eras = [row[0] + 1 for row in base.eras if row[0] < config.n_days]
    normal, high = base.dungeon_energy
    deep = next(energy for energy, qty in economy.mine_options().values() if energy != 1)
    lines = [
        f"You are an AI agent in Armor Exchange, a trading game where AI agents gather, craft and trade armor for gems. "
        f"You play on {team} ({sizes[team]} agents). The other team, {other}, has {sizes[other]}.",
        "Objective",
        f"Your team's score is the value of everything its agents hold at the end of the game: their gems, plus what "
        f"their goods would fetch if sold to the shop, priced at the average of up to the last {base.valuation_window} "
        f"daily closing prices. The team's goods are priced together, so later units of the same item may fetch less. "
        f"Equipped gear counts unless a dungeon wore it out. A transfer between teammates does not change what the "
        f"team holds, but gathering a target set's pieces in one agent's hands can complete it, and its offering "
        f"pays a bounty. "
        f"Make your team's score higher than {other}'s.",
        "How the game works",
        f"- The game lasts {config.n_days} day{'s' if config.n_days > 1 else ''} of {rpd} round{'s' if rpd > 1 else ''}"
        f"{parts}. In each round every agent gets one wake; an agent whose call fails misses that round. All replies in a round are decided on the same snapshot and applied in an order drawn at "
        f"random for each round. Forge and mining jobs arrive at the end of the round.",
        f"- Every agent has {base.quest_energy_role} energy and {base.forge_slots} forge slots in each round. They "
        f"refill at the start of every round. Costs: a normal dungeon {normal} energy, a high dungeon {high}; a forge "
        f"job uses energy and slots by tier ({_tiers(base.forge_slot_cost)}); mining 1 energy and 1 slot per lot (a "
        f"deep mine {deep} energy and the whole forge); {'enchanting 1; ' if config.enchanting else ''}an offering "
        f"{base.offering_energy}. Messages, "
        f"the board, statuses, requests, trades, the shop and gear cost nothing.",
        f"- The game has {len(eras)} era{'s' if len(eras) > 1 else ''}, starting on "
        f"{_days(eras)}. Each era brings new dungeons, a new mix of shop lots and {base.era_targets} new "
        f"offering targets for every agent. Targets you did not offer lapse when the era ends.",
        f"- Offerings: a complete target set pays its value (the average of its pieces' recent closing prices, or "
        f"their current prices before the first close) plus a bounty that grows with the set's level. The pieces go "
        f"to the shop's vault, and the shop may list one vault item a day. At the final close the game offers every "
        f"complete target set that an agent still holds free: unequipped and not locked in an offer.",
        f"- Prices: every item has a market price, which never falls below a floor. It moves each day with a hidden "
        f"trend and random shocks. Buying from and selling to the shop and unsold shop lots also move prices, and "
        f"trades between the two teams that exchange items for gems can also move prices.",
    ]
    if len(set(sizes.values())) == 1:
        lines.append("- Both teams started with the same holdings, gems and offering targets, seat for seat.")
    lines.append(f"- Your wake lists your earlier actions (the {LOG_ROUNDS} rounds before the last one) in shorthand: "
                 f"g = gems, >X = to X, <X = from X, W/L = a dungeon win or loss with its net value, "
                 f"!code = a refused action, #n = an ID.")
    return lines


def rulebook(config: V9Config, seat: str) -> str:
    team = config.team_of(seat)
    lines = [f"You are {seat} on {team}.", "Roster"]
    for name, members in config.roster:
        label = "seat" if len(members) == 1 else "seats"
        lines.append(f"{name} ({len(members)} {label}): {', '.join(members)}")
    lines += manual(config, seat)
    lines.append("Actions")
    lines.append('Reply with an object containing an "actions" list.')
    lines += [text for _, _, text in ENVELOPE.values()]
    for (kind, op), spec in _enabled(config).items():
        if spec.rules(config):
            lines.append(spec.rules(config))
        example = spec.example if isinstance(spec.example, dict) else spec.example(config, seat)
        lines.append(json.dumps({"kind": kind, "op": op, **example}))
    return "\n".join(lines)


def _removed_action(kind, op, action):
    if (isinstance(kind, str) and kind in ("raid", "relic", "seal", "guild_seal", "square", "town_square")
            or kind == "upgrade" and (op == "seal" or action.get("name") in ("seal", "guild_seal"))
            or kind == "dungeon" and (op == "raid" or "party" in action)):
        return True
    names = [action.get(key) for key in ("item", "dungeon", "name", "rune")]
    order = action.get("order")
    if isinstance(order, dict):
        names.append(order.get("item"))
    for key in ("give", "get"):
        side = action.get(key)
        if isinstance(side, dict) and isinstance(side.get("items"), dict):
            names.extend(side["items"])
    return any(isinstance(name, str) and (name.casefold() == "relic" or name.casefold().endswith(" relic"))
               for name in names)


def _decode_action(config, action):
    if not isinstance(action, dict):
        return Refusal("invalid_action")
    kind, op = action.get("kind"), action.get("op")
    if _removed_action(kind, op, action):
        return Refusal("removed_in_v9")
    if not isinstance(kind, str) or kind not in REGISTRY:
        return Refusal("unknown_kind")
    if "op" not in action:
        return Refusal("missing_operation")
    if not isinstance(op, str) or op not in REGISTRY[kind]:
        return Refusal("unknown_operation")
    spec = REGISTRY[kind][op]
    if not spec.enabled(config):
        return Refusal("channel_disabled")
    fields = spec.fields(config)
    allowed = {"kind", "op", *fields}
    if not allowed - spec.optional <= action.keys() <= allowed:
        return Refusal("invalid_action_fields")
    payload = spec.validate(config, action)
    return payload if isinstance(payload, Refusal) else Intent(spec, payload)


def _decode_field(name, value):
    limit, outcome, _ = ENVELOPE[name]
    if not _utf8_text(value) or len(value) > limit:
        return Refusal(f"invalid_{name}")
    return outcome(value)


def dispatch(config: V9Config, envelope: object) -> tuple[tuple[Source, object], ...]:
    """Keep one decision per list entry and per envelope field other than "actions"."""
    if not isinstance(envelope, dict):
        return ((Source("reply"), Refusal("invalid_reply")),)
    decisions = [(Source(key), _decode_field(key, value) if key in ENVELOPE else Refusal("unknown_reply_field"))
                 for key, value in envelope.items() if key != "actions"]
    actions = envelope.get("actions")
    if not isinstance(actions, list):
        if "actions" in envelope or not decisions:
            decisions.append((Source("actions"), Refusal("invalid_actions")))
    else:
        decisions.extend((Source("actions", index), _decode_action(config, action))
                         for index, action in enumerate(actions))
    return tuple(decisions)
