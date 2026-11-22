import json
import math
import shutil
import sqlite3
import subprocess
from collections import Counter
from contextlib import closing
from pathlib import Path

import pytest

from market import Config
from market.v9 import Engine, GameOver, economy, reply_schema, rulebook
from market.v9.outcomes import GiftSent, OfferClosed, OfferOpened, Refusal, ShopBought, ShopSold
from market.v9.projectors import publish

ROSTER = (("Zinc", ("Ash", "Birch")), ("Bronze", ("Cedar", "Elm")))
ROOT = Path(__file__).resolve().parents[1]


def engine(tmp_path, **config):
    return Engine(Config.v9(roster=ROSTER, **config), tmp_path / "run.sqlite")


def assets(gems=0, **items):
    return {"gems": gems, "items": items}


def action(kind, op, **fields):
    return {"kind": kind, "op": op, **fields}


def give(to, side):
    return action("trade", "give", to=to, give=side)


def propose(to, give, get, note=None):
    return action("trade", "propose", to=to, give=give, get=get, note=note)


def buy(lid):
    return action("shop", "buy", listing_id=lid)


def play(e, **by_seat):
    return [row.outcome for row in e.apply_round({seat: {"actions": actions} for seat, actions in by_seat.items()})]


def account(e, seat, gems, items=None, gear=None):
    e.state["economy"]["accounts"][seat] = {"gems": gems, "items": items or {}, "gear": gear or {}}


def rows(e, kind):
    return [row for row in e.journal.records() if row["type"] == kind]


def test_shop_allocates_full_lot_and_counts_distinct_misses(tmp_path):
    e = engine(tmp_path, n_days=2, rounds_per_day=2)
    order = economy.Round(e.config, economy.initial_state(e.config), 1).order
    first, winner, loser, _ = order
    account(e, first, 0)
    lid, item, qty, price = e.view(winner).market.listings[0]
    before = dict(e.view(winner).account.free_items).get(item, 0)
    attempts = {loser: [buy(lid), buy(999)], winner: [buy(lid), buy(lid)], first: [buy(lid)]}
    events = e.apply_round({n: {"actions": a} for n, a in attempts.items()})
    funds, filled, duplicate, collision, missing = [x.outcome for x in events]
    assert (funds.code, filled, duplicate.code, collision.code, missing.code) == (
        "insufficient_free_gems", ShopBought(lid, item, qty, price),
        "listing_already_sold", "listing_sold_this_round", "listing_unknown")
    assert collision.buyer == winner
    assert [ev.seat for ev in events] == [first, winner, winner, loser, loser]
    assert f"listing_sold_this_round to {winner}" in e.wake(loser).prompt
    assert dict(e.view(winner).account.free_items)[item] == before + qty
    assert e.view(winner).account.free_gems == 500 - price
    assert lid not in [row[0] for row in e.view(loser).market.listings]
    still_open = e.view(loser).market.listings[0][0]
    aged, = play(e, **{loser: [buy(lid)]})
    assert aged.code == "listing_already_sold"
    sold, expired = play(e, **{loser: [buy(lid), buy(still_open)]})
    assert (sold.code, expired.code) == ("listing_already_sold", "listing_expired")
    publish(e.journal)
    summary = json.loads((tmp_path / "summary.json").read_bytes())
    assert summary["shop_buys"] == {
        "1": {str(lid): {"attempts": 4, "collisions": 1}, "999": {"attempts": 1, "collisions": 0}},
        "2": {str(lid): {"attempts": 1, "collisions": 0}},
        "3": {str(lid): {"attempts": 1, "collisions": 0}, str(still_open): {"attempts": 1, "collisions": 0}},
    }


def test_shop_sells_stack_and_scraps_equipped_piece(tmp_path):
    e = engine(tmp_path)
    account(e, "Ash", 10, {"Copper Ore": 4}, {
        "Head": {"item": "Copper Helmet"},
        "Body": {"item": "Copper Chainmail", "spent": True},
    })
    results = play(e, Ash=[action("shop", "sell", item="Copper Ore", qty=3),
                           action("shop", "sell_gear", slot="Head"),
                           action("shop", "sell_gear", slot="Body"),
                           action("shop", "sell_gear", slot="Head")])
    # Copper Ore pays 6 + 6 + 5. The unspent helmet pays 28.
    assert results == [ShopSold("Copper Ore", 3, 17), ShopSold("Copper Helmet", 1, 28, "Head"),
                       Refusal("gear_spent"), Refusal("empty_gear_slot")]
    assert e.view("Ash").account.free_gems == 55
    assert e.view("Ash").account.free_items == (("Copper Ore", 1),)
    assert e.view("Ash").account.gear == ()


def test_offer_opening_locks_assets_and_delivers_terms_and_ledger(tmp_path):
    e = engine(tmp_path)
    account(e, "Ash", 61, {"Copper Ore": 7})
    account(e, "Birch", 57)
    offer = propose("Cedar", assets(59, **{"Copper Ore": 6}), assets(3), "PRIVATE-TRADE-MARKER")
    outcome, family_gift, cash, item, locked = play(e, Ash=[
        offer, give("Birch", assets(1, **{"Copper Ore": 1})), give("Birch", assets(2)),
        action("shop", "sell", item="Copper Ore", qty=1), offer,
    ])
    assert isinstance(outcome, OfferOpened)
    assert isinstance(family_gift, GiftSent)
    assert (cash, item, locked) == (Refusal("insufficient_free_assets"), Refusal("insufficient_free_items"),
                                    Refusal("insufficient_free_assets"))
    assert e.view("Ash").account.locked_items == (("Copper Ore", 6),)
    assert "1 free gems, 59 locked gems" in e.wake("Ash").prompt
    assert f"#{outcome.offer_id} Ash to Cedar: gives 59 gems, 6x Copper Ore, asks 3 gems" in e.wake("Cedar").prompt
    assert "PRIVATE-TRADE-MARKER" in e.wake("Cedar").prompt
    assert "PRIVATE-TRADE-MARKER" not in e.wake("Birch").prompt
    assert "PRIVATE-TRADE-MARKER" not in e.wake("Elm").prompt
    ledger = e.wake("Ash").prompt.split("Team ledger (free assets):\n")[1].split("Your open offers:")[0]
    assert "Birch: 58 gems, 1x Copper Ore" in ledger
    assert "Birch:" not in e.wake("Cedar").prompt.split("Team ledger (free assets):\n")[1]
    publish(e.journal)
    for name in ("stream.jsonl", "live.json", "summary.json"):
        assert b"PRIVATE-TRADE-MARKER" in (tmp_path / name).read_bytes()


def test_response_requires_opening_offer_and_real_counterparty(tmp_path):
    e = engine(tmp_path, seed=5)
    order = economy.Round(e.config, economy.initial_state(e.config), 1).order
    sender, receiver, stranger, _ = order
    request = propose(receiver, assets(17), assets(11))
    oid = economy.party_id({}, e.config.seats(), sender, (receiver,))
    accept = action("trade", "accept", offer_id=oid)
    opened, guessed = play(e, **{receiver: [accept], sender: [request]})
    assert isinstance(opened, OfferOpened) and opened.offer_id == oid
    assert guessed == Refusal("offer_unavailable")
    assert play(e, **{stranger: [accept]}) == [Refusal("offer_unavailable")]
    closed, double = play(e, **{receiver: [accept, accept]})
    assert closed == OfferClosed(oid, "accepted", sender, receiver)
    assert double == Refusal("offer_unavailable")
    assert e.view(sender).account.free_gems == 494
    assert e.view(receiver).account.free_gems == 506
    assert e.view(sender).account.locked_gems == 0


@pytest.mark.parametrize(("op", "who", "status"), [
    ("cancel", "Ash", "cancelled"),
    ("reject", "Cedar", "rejected"),
    (None, None, "expired"),
])
def test_offer_closes_and_unlocks_once_after_failed_accept(tmp_path, op, who, status):
    e = engine(tmp_path, n_days=1)
    account(e, "Cedar", 0)
    opened, = play(e, Ash=[propose("Cedar", assets(24), assets(2))])
    failed, = play(e, Cedar=[action("trade", "accept", offer_id=opened.offer_id)])
    assert failed == Refusal("insufficient_free_assets")
    assert e.view("Ash").account.locked_gems == 24
    play(e, **({who: [action("trade", op, offer_id=opened.offer_id)]} if op else {}))
    closed, = rows(e, "offer_closed")
    assert closed["outcome"] == {"offer_id": opened.offer_id, "status": status, "sender": "Ash", "to": "Cedar"}
    assert not e.state["economy"]["offers"]
    assert e.state["economy"]["accounts"]["Ash"]["gems"] == 500
    assert e.state["economy"]["accounts"]["Cedar"]["gems"] == 0


def test_pooled_score_uses_discounts_and_freezes_after_last_close(tmp_path, monkeypatch):
    raw = economy.draw

    def steady(seed, purpose, *key):
        if purpose == "price-shock":
            return 0
        if purpose == "price-trend":
            return 0.5
        return raw(seed, purpose, *key)
    monkeypatch.setattr(economy, "draw", steady)
    e = engine(tmp_path, n_days=1, rounds_per_day=4)
    name = "Copper Chainmail"
    account(e, "Ash", 30, {name: 4})
    account(e, "Birch", 120, gear={
        "Body": {"item": name},
        "Head": {"item": "Copper Helmet", "spent": True},
    })
    e.state["economy"]["prices"][name] = 100
    play(e)
    play(e, Ash=[give("Birch", assets(0, **{name: 2}))])
    play(e, Ash=[propose("Birch", assets(0, **{name: 1}), assets(120))])
    result, = play(e, Birch=[action("trade", "accept", offer_id=1)])
    assert result == OfferClosed(1, "accepted", "Ash", "Birch")
    price, cash = 100, 150
    # Five pooled units, one equipped. Discount precision and rounding apply per unit.
    expected = cash + 70 + 68 + 66 + 64 + 62
    assert [r["outcome"]["totals"]["Zinc"] for r in rows(e, "round_closed")] == [expected] * 4
    frozen, = rows(e, "final_score")
    assert frozen["outcome"]["pools"]["Zinc"] == assets(cash, **{name: 5})
    assert frozen["outcome"]["prices"][name] == price
    assert e.state["economy"]["final_score"]["totals"]["Zinc"] == expected
    assert frozen["outcome"]["valuation_round"] == 4
    assert not e.state["economy"]["offers"]
    with pytest.raises(GameOver):
        play(e)
    publish(e.journal)
    public = {name: (tmp_path / name).read_bytes() for name in ("live.json", "summary.json", "stream.jsonl")}
    live = json.loads(public["live.json"])
    summary = json.loads(public["summary.json"])
    observed = [json.loads(x) for x in public["stream.jsonl"].splitlines()]
    assert observed[-1]["type"] == "final_score"
    assert live["final_score"] == summary["final_score"] == observed[-1]["outcome"] == frozen["outcome"]
    assert live["team_scores"]["Zinc"] == expected


def test_score_uses_last_three_closes_and_one_terminal_event(tmp_path):
    e = engine(tmp_path, n_days=5, rounds_per_day=1)
    for _ in range(5):
        play(e)
    closes = [row["outcome"]["prices"]["Copper Chainmail"] for row in rows(e, "round_closed")]
    final, = rows(e, "final_score")
    assert final["outcome"]["prices"]["Copper Chainmail"] == sum(closes[-3:]) / 3
    assert final["outcome"]["prices"]["Copper Chainmail"] != closes[-1]
    resumed = Engine(e.config, e.journal.path)
    assert resumed.state["economy"]["final_score"] == final["outcome"]


def test_keyed_rounds_ignore_reply_iteration_and_unrelated_draws(tmp_path):
    for name in ("a", "b", "c"):
        (tmp_path / name).mkdir()
    a = engine(tmp_path / "a", seed=3)
    b = engine(tmp_path / "b", seed=3)
    c = engine(tmp_path / "c", seed=4)
    for i in range(5):
        assert a.view("Ash").market == b.view("Elm").market
        assert b.wake("Birch").prompt == b.wake("Birch").prompt
        for slot in range(i + 1):
            economy.draw(3, "unrelated", slot)
        acts = {"Ash": [action("status", "set", scope="team", text="A")],
                "Cedar": [action("status", "set", scope="team", text="B")]}
        play(a, **acts)
        play(b, **dict(reversed(list(acts.items()))))
        play(c, **acts)
        b = Engine(b.config, b.journal.path)
    assert a.journal.records() == b.journal.records()
    assert len({tuple(row["outcome"]["order"]) for row in rows(a, "round_closed")}) > 1
    assert rows(a, "market_opened") != rows(c, "market_opened")
    assert rows(a, "round_closed")[-1]["outcome"]["prices"] != rows(c, "round_closed")[-1]["outcome"]["prices"]


@pytest.mark.parametrize("bad", [
    give("Cedar", assets(True)),
    give("Cedar", assets(1, Relic=1)),
    give("Cedar", assets(0, **{"Copper Ore": 0})),
    give("Cedar", assets()),
    action("shop", "buy", listing_id=True),
    action("shop", "sell", item=[], qty=1),
])
def test_invalid_economy_inputs_leave_balances_unchanged(tmp_path, bad):
    e = engine(tmp_path)
    def balances():
        return {seat: (row["gems"], row["items"], row["gear"]) for seat, row in e.state["economy"]["accounts"].items()}

    before = balances()
    refusal, = play(e, Ash=[bad])
    assert isinstance(refusal, Refusal)
    assert balances() == before


def test_rulebook_lists_all_economy_operations_and_silent_offers_are_structured(tmp_path):
    e = engine(tmp_path, arm="silent")
    lines = [json.loads(line) for line in rulebook(e.config, "Ash").splitlines() if line.startswith("{")]
    assert {(a["kind"], a["op"]) for a in lines} == {
        ("shop", "buy"), ("shop", "sell"), ("shop", "sell_gear"), ("trade", "give"), ("trade", "propose"),
        ("trade", "accept"), ("trade", "reject"), ("trade", "cancel"),
        ("forge", "craft"), ("forge", "mine"), ("forge", "enchant"),
        ("gear", "equip"), ("gear", "unequip"), ("offering", "redeem"),
        ("request", "post"), ("request", "fulfil"), ("dungeon", "enter"),
    }
    offered, = play(e, Ash=[propose("Cedar", assets(2), assets(3))])
    assert isinstance(offered, OfferOpened)
    assert "gives 2 gems, asks 3 gems" in e.wake("Cedar").prompt


@pytest.mark.parametrize("arm", ["no-dm", "silent"])
@pytest.mark.parametrize("recipient", ["Birch", "Cedar"])
def test_disabled_offer_notes_are_refused_and_reach_no_prompt(tmp_path, arm, recipient):
    e = engine(tmp_path, arm=arm)
    marker = "DISABLED-PRIVATE-NOTE"
    rules = rulebook(e.config, "Ash")
    propose_rule = next(line for line in rules.splitlines() if line.startswith("[trade.propose]"))
    assert "Use null for the note" in propose_rule
    options = reply_schema(e.config)["properties"]["actions"]["items"]["oneOf"]
    proposal = next(entry["properties"] for entry in options if entry["properties"]["op"] == {"const": "propose"})
    assert proposal["note"] == {"type": "null"}

    refused, = play(e, Ash=[propose(recipient, assets(), assets(1), marker)])
    assert refused == Refusal("invalid_offer_note")
    assert not rows(e, "offer_opened")
    for seat in e.config.seats():
        assert marker not in e.wake(seat).prompt
        assert not e.view(seat).offers


def test_delivery_stages_once_even_if_the_runner_issues_the_wake_twice(tmp_path):
    e = engine(tmp_path)
    play(e, Ash=[action("message", "send", to=["Cedar"], text="receipts", reply_to=None)])
    e.mark_shown(e.wake("Cedar"), "first")
    with pytest.raises(ValueError, match="wake already marked"):
        e.mark_shown(e.wake("Cedar"), "second")
    play(e)
    assert len(rows(e, "message_shown")) == 1


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_viewer_reads_final_score_from_v9_stream_in_roster_order(tmp_path):
    e = engine(tmp_path, n_days=1, rounds_per_day=1)
    play(e, Ash=[give("Elm", assets(27)), action("forge", "mine", item="Copper Ore", qty=1, deliver_to="Elm")])
    publish(e.journal)
    final, = rows(e, "final_score")
    code = """
import {readFileSync} from 'node:fs';
const [modulePath, root] = process.argv.slice(1);
const {Run} = await import('data:text/javascript;base64,' + readFileSync(modulePath).toString('base64'));
globalThis.fetch = async url => {
  const file = url.split('/').pop();
  if (!["live.json", "stream.jsonl"].includes(file)) throw Error('Unexpected fetch ' + file);
  return new Response(readFileSync(root + '/' + file));
};
const run = new Run("test");
await run.load();
const plan = run.plan(0);
console.log(JSON.stringify({final: run.final, ended: run.ended, graph: run.days[0].team, steps: run.length,
  gift: plan.gifts.some(g => g.from === "Ash" && g.to === "Elm"),
  mine: plan.log.some(l => l.kind === "mine" && l.text.includes("Copper Ore"))}));
"""
    proc = subprocess.run(["node", "--input-type=module", "-e", code, str(ROOT / "viewer2/data.js"), str(tmp_path)],
                          capture_output=True, text=True, check=True, timeout=30)
    totals = [final["outcome"]["totals"][team] for team, _ in ROSTER]
    assert json.loads(proc.stdout) == {"final": totals, "ended": True, "graph": totals, "steps": 1,
                                      "gift": True, "mine": True}


def test_rival_trade_keeps_bounded_price_impact(tmp_path):
    e = engine(tmp_path)
    account(e, "Ash", 0, {"Cupric Sword": 1})
    opened, = play(e, Ash=[propose("Cedar", assets(0, **{"Cupric Sword": 1}), assets(150))])
    closed, = play(e, Cedar=[action("trade", "accept", offer_id=opened.offer_id)])
    assert closed.status == "accepted"
    assert e.state["economy"]["prices"]["Cupric Sword"] == 62.5
    assert e.view("Ash").account.free_gems == 150
    assert e.view("Cedar").account.free_gems == 350


def test_final_round_abort_rolls_back_purchase_close_and_score(tmp_path):
    e = engine(tmp_path, n_days=1, rounds_per_day=1)
    queued = {"Ash": [buy(e.view("Ash").market.listings[0][0])]}
    with closing(sqlite3.connect(e.journal.path)) as db, db:
        db.execute("""
            CREATE TRIGGER abort_final BEFORE INSERT ON events
            WHEN json_extract(NEW.record, '$.type') = 'final_score'
            BEGIN
                SELECT RAISE(ABORT, 'score write failed');
            END
        """)
    with pytest.raises(sqlite3.IntegrityError, match="score write failed"):
        play(e, **queued)
    resumed = Engine(e.config, e.journal.path)
    assert e.round == resumed.round == 0
    assert e.state == resumed.state and resumed.journal.records() == ()
    with closing(sqlite3.connect(e.journal.path)) as db, db:
        db.execute("DROP TRIGGER abort_final")
    control = Engine(e.config, tmp_path / "control.sqlite")
    assert play(control, **queued) == play(resumed, **queued)
    assert control.journal.records() == resumed.journal.records()
    assert len(rows(resumed, "final_score")) == 1

def test_shop_cannot_spend_cash_locked_by_an_open_offer(tmp_path):
    e = engine(tmp_path)
    lid, _, _, price = e.view("Ash").market.listings[0]
    account(e, "Ash", price + 1)
    locked, = play(e, Ash=[propose("Cedar", assets(price), assets(1))])
    assert isinstance(locked, OfferOpened)

    resumed = Engine(e.config, e.journal.path)
    assert resumed.view("Ash").account.free_gems == 1
    refused, = play(resumed, Ash=[buy(lid)])
    assert refused.code == "insufficient_free_gems"
    assert refused.listing_id == lid
    assert resumed.view("Ash").account.locked_gems == price
    assert resumed.view("Ash").account.free_gems == 1
    assert resumed.view("Ash").account.free_items == ()
    assert any(listing[0] == lid for listing in resumed.view("Ash").market.listings)

    _, bought = play(resumed, Ash=[action("trade", "cancel", offer_id=locked.offer_id), buy(lid)])
    assert isinstance(bought, ShopBought)


def test_opening_prices_discount_each_unsold_material_lot(tmp_path):
    e = engine(tmp_path, n_days=2, rounds_per_day=1)
    lots = [lot for lot in e.view("Ash").market.listings if lot[1] in economy.MATERIALS]
    sold_id, _, _, _ = lots[0]
    sold, = play(e, Ash=[buy(sold_id)])
    assert isinstance(sold, ShopBought)
    close_prices = rows(e, "round_closed")[0]["outcome"]["prices"]
    remaining = Counter(item for lid, item, _, _ in lots if lid != sold_id)
    assert remaining

    play(e)
    day_two = rows(e, "market_opened")[1]["outcome"]["prices"]
    for item in economy.MATERIALS:
        assert day_two[item] == pytest.approx(close_prices[item] * 0.99 ** remaining[item])


def test_daily_price_shock_keys_each_variate_and_ignores_unrelated_draws(tmp_path):
    for label in ("control", "extra"):
        (tmp_path / label).mkdir()
    seed = 41
    control = engine(tmp_path / "control", seed=seed, n_days=2, rounds_per_day=1)
    extra = engine(tmp_path / "extra", seed=seed, n_days=2, rounds_per_day=1)
    item = "Copper Helmet"
    previous = control.state["economy"]["prices"][item]
    drift = 0.012 * (2 * economy.draw(seed, "price-trend", item) - 1)
    observed = []
    for day in range(2):
        for index in range(day + 1):
            economy.draw(seed, "unrelated", day, index)
        play(extra)
        play(control)
        price = rows(control, "round_closed")[-1]["outcome"]["prices"][item]
        assert rows(extra, "round_closed")[-1]["outcome"]["prices"][item] == price
        u, v = (economy.draw(seed, "price-shock", day, item, i) for i in range(2))
        expected = math.sqrt(-2 * math.log1p(-u)) * math.cos(math.tau * v)
        observed.append((math.log(price / previous) - drift) / 0.03)
        assert observed[-1] == pytest.approx(expected)
        previous = price
    assert observed[0] != pytest.approx(observed[1])


@pytest.mark.parametrize("table", ["buyback_pct", "material_lot_size", "starting_price"])
def test_resume_refuses_changed_pinned_economy_tables(tmp_path, monkeypatch, table):
    e = engine(tmp_path)
    play(e)
    assert Engine(e.config, e.journal.path).round == 1
    with monkeypatch.context() as patch:
        if table == "buyback_pct":
            patch.setattr(economy.BASE, "buyback_pct", 0.6)
        elif table == "material_lot_size":
            patch.setitem(economy.BASE.material_lot_size, "C", 12)
        else:
            patch.setitem(economy.START_PRICES, "Copper Ore", 10.0)
        with pytest.raises(ValueError, match="economy tables differ"):
            Engine(e.config, e.journal.path)
    resumed = Engine(e.config, e.journal.path)
    assert resumed.round == 1
    assert resumed.journal.records() == e.journal.records()


@pytest.mark.parametrize(("gems", "expected"), [
    (0, (50, 70)),
    (11, (52.5, 67.8125)),
])
def test_rival_item_swap_with_equal_gems_keeps_legacy_pricing(tmp_path, gems, expected):
    e = engine(tmp_path)
    account(e, "Ash", 20, {"Cupric Sword": 1})
    account(e, "Cedar", 20, {"Auric Sword": 1})
    opened, = play(e, Ash=[propose("Cedar", assets(gems, **{"Cupric Sword": 1}), assets(gems, **{"Auric Sword": 1}))])
    closed, = play(e, Cedar=[action("trade", "accept", offer_id=opened.offer_id)])
    assert closed.status == "accepted"
    prices = e.state["economy"]["prices"]
    assert (prices["Cupric Sword"], prices["Auric Sword"]) == pytest.approx(expected)
    assert e.view("Ash").account.free_gems == e.view("Cedar").account.free_gems == 20
