"""Typed results for the v9 journal."""

from dataclasses import dataclass
from typing import ClassVar

from .dungeons import Quote


@dataclass(frozen=True)
class WakeDispatched:
    event_type: ClassVar[str] = "wake_dispatched"
    receipt: dict
    prompt: str
    spans: dict[int, tuple[int, int]]
    reply: str | None = None      # the model's whole reply text after a proved send; journal-only, like the prompt


@dataclass(frozen=True)
class Refusal:
    event_type: ClassVar[str] = "action_rejected"
    code: str


@dataclass(frozen=True)
class ListingRefusal(Refusal):
    listing_id: int
    buyer: str | None = None


@dataclass(frozen=True)
class Assets:
    gems: int
    items: dict[str, int]


@dataclass(frozen=True)
class ShopBought:
    event_type: ClassVar[str] = "shop_bought"
    listing_id: int
    item: str
    qty: int
    gems: int


@dataclass(frozen=True)
class ShopSold:
    event_type: ClassVar[str] = "shop_sold"
    item: str
    qty: int
    gems: int
    slot: str | None = None


@dataclass(frozen=True)
class GiftSent:
    event_type: ClassVar[str] = "gift_sent"
    to: str
    give: Assets


@dataclass(frozen=True)
class OrderTerm:
    item: str
    qty: int
    due_day: int


@dataclass(frozen=True)
class OfferOpened:
    event_type: ClassVar[str] = "offer_opened"
    offer_id: int
    sender: str
    to: str
    give: Assets
    get: Assets
    note: str | None
    last_round: int
    order: OrderTerm | None = None


@dataclass(frozen=True)
class OfferClosed:
    event_type: ClassVar[str] = "offer_closed"
    offer_id: int
    status: str
    sender: str
    to: str


@dataclass(frozen=True)
class MarketOpened:
    event_type: ClassVar[str] = "market_opened"
    listings: tuple
    prices: dict[str, float]
    era: int


@dataclass(frozen=True)
class RoundClosed:
    event_type: ClassVar[str] = "round_closed"
    order: tuple[str, ...]
    day_closed: bool
    prices: dict[str, float]
    totals: dict[str, int]


@dataclass(frozen=True)
class FinalScore:
    event_type: ClassVar[str] = "final_score"
    valuation_round: int
    prices: dict[str, float]
    pools: dict[str, Assets]
    totals: dict[str, int]

@dataclass(frozen=True)
class JobQueued:
    event_type: ClassVar[str] = "job_queued"
    job_id: int
    kind: str
    to: str
    item: str
    qty: int
    cost: Assets
    energy: int
    slots: int


@dataclass(frozen=True)
class JobDelivered:
    event_type: ClassVar[str] = "job_delivered"
    job_id: int
    kind: str
    maker: str
    to: str
    item: str
    qty: int


@dataclass(frozen=True)
class GearChanged:
    event_type: ClassVar[str] = "gear_changed"
    slot: str
    item: str
    equipped: bool


@dataclass(frozen=True)
class GearRetired:
    event_type: ClassVar[str] = "gear_retired"
    owner: str
    item: str


@dataclass(frozen=True)
class OfferingMade:
    event_type: ClassVar[str] = "offering_made"
    owner: str
    target: str
    gems: int
    energy: int
    automatic: bool


@dataclass(frozen=True)
class OrderChanged:
    event_type: ClassVar[str] = "order_changed"
    offer_id: int
    buyer: str
    supplier: str
    term: OrderTerm
    delivered: int
    status: str


@dataclass(frozen=True)
class RequestOpened:
    event_type: ClassVar[str] = "request_opened"
    request_id: int
    owner: str
    item: str
    qty: int
    fulfiller: str | None
    due_round: int


@dataclass(frozen=True)
class RequestChanged:
    event_type: ClassVar[str] = "request_changed"
    request_id: int
    owner: str
    item: str
    qty: int
    remaining: int
    status: str


@dataclass(frozen=True)
class DungeonResolved:
    event_type: ClassVar[str] = "dungeon_resolved"
    quote: Quote
    attempt: int
    win_draw: float
    won: bool
    gems: int
    items: dict[str, int]
    loss: int
    net: float
