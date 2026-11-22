import json

import pytest

from market import Config
from market.v9 import Engine, dungeons, economy, rulebook
from market.v9.outcomes import DungeonResolved, GearChanged, JobQueued, OfferingMade, Refusal, RequestChanged
from market.v9.projectors import publish
from v9.fuzz_slice4b import ROSTER, action, checked_round

KIT = ("Copper Helmet", "Copper Chainmail", "Copper Greaves")
SLOTS = ("Head", "Body", "Legs")
COPPER = "Copper Ore"


def game(tmp_path, roster=ROSTER, name="run", **settings):
    return Engine(Config.v9(roster=roster, **settings), tmp_path / f"{name}.sqlite")


def account(game, seat, gems=500, items=None, armored=False):
    gear = {slot: {"item": item} for slot, item in zip(SLOTS, KIT)} if armored else {}
    game.state["economy"]["accounts"][seat].update(gems=gems, items=items or {}, gear=gear)


def play(game, **actions):
    return [event.outcome for event in checked_round(game, {seat: {"actions": acts} for seat, acts in actions.items()})]


def rows(game, kind):
    return [row["outcome"] for row in game.journal.records() if row["type"] == kind]


def propose(to, gems, items=None, *, order=None):
    args = {"to": to, "give": {"gems": gems, "items": items or {}}, "get": {"gems": 0, "items": {}}, "note": None}
    return action("trade", "propose", **args, **({"order": order} if order else {}))


def give(to, **items):
    return action("trade", "give", to=to, give={"gems": 0, "items": items})


def enter(name="Copper Mines"):
    return action("dungeon", "enter", dungeon=name)


def test_private_rival_activity_leaves_every_visible_id_unchanged(tmp_path):
    def board(text):
        return action("board", "post", type="note", text=text)

    def message(to, text):
        return action("message", "send", to=to, text=text, reply_to=None)

    def mine(to):
        return action("forge", "mine", item=COPPER, qty=1, deliver_to=to)

    def request():
        return action("request", "post", item=COPPER, qty=1, due_round=7)

    order = {"item": COPPER, "qty": 1, "due_day": 3}

    def scenario(busy):
        e = game(tmp_path, name=str(busy), global_status=False)
        rival = {"Cedar": [board("rival-1"), board("rival-2"), message(["Elm"], "rival-dm"),
                          propose("Elm", 3, order=order), mine("Elm"), request()]} if busy else {}
        play(e, Ash=[board("ally-1"), message(["Birch"], "ally-dm-1"),
                     propose("Birch", 3, order=order), mine("Ash"), request()], **rival)
        own_order, = e.view("Birch").offers
        play(e, Ash=[board("ally-2"), message(["Birch"], "ally-dm-2"), propose("Birch", 5), request()],
             Birch=[action("trade", "accept", offer_id=own_order.offer_id)],
             Cedar=[message(["Ash"], "cross-team-dm"), propose("Ash", 3, order=order)])
        view = e.view("Ash")
        cross_offer, = [o.offer_id for o in view.offers if o.sender == "Cedar"]
        play(e, Ash=[action("trade", "accept", offer_id=cross_offer), mine("Ash")])
        ash, birch = e.view("Ash"), e.view("Birch")
        return {
            "board": tuple(p.post_id for p in ash.board),
            "outbox": tuple(m.msg_id for m in view.outbox),
            "inbox": tuple((m.sender, m.msg_id) for m in view.inbox + birch.inbox),
            "offers": tuple(o.offer_id for o in view.offers),
            "orders": tuple(o.offer_id for o in ash.orders),
            "requests": tuple(r.request_id for r, _ in ash.requests),
            "jobs": tuple(receipt for receipt in ash.account.receipts if receipt.startswith("Queued mine #")),
            "listings": tuple(row[0] for row in ash.market.listings),
        }

    quiet, busy = scenario(False), scenario(True)
    assert all(quiet.values())
    assert len(quiet["orders"]) == 2
    assert quiet == busy


def force(game, monkeypatch, win_draw):
    raw = economy.draw

    def draw(seed, purpose, *key):
        if purpose == "dungeon" and key[-2] == "win":
            return win_draw
        return raw(seed, purpose, *key)

    monkeypatch.setattr(economy, "draw", draw)


def test_jobs_charge_before_close_deliver_once_and_reach_ally_wake(tmp_path):
    e = game(tmp_path)
    account(e, "Ash", gems=40, items={COPPER: 7})
    account(e, "Birch", gems=13)
    account(e, "Cedar")
    queue = action("forge", "craft", item=KIT[0], deliver_to="Birch")
    mine = action("forge", "mine", item=COPPER, qty=1, deliver_to="Birch")
    # Even a later same-seat action cannot equip a queued output.
    results = play(e, Ash=[queue, mine, mine, mine],
                   Birch=[action("gear", "equip", item=KIT[0])])
    jobs = [job for job in results if isinstance(job, JobQueued)]
    assert [(job.kind, job.item, job.qty) for job in jobs] == [
        ("forge", KIT[0], 1), ("mine", COPPER, 3), ("mine", COPPER, 3)]
    assert Refusal("forge_budget") in results and Refusal("insufficient_free_items") in results
    ash = e.state["economy"]["accounts"]["Ash"]
    assert (ash["gems"], ash["items"], ash["energy"], ash["job_slots"]) == (30, {COPPER: 4}, 2, 0)
    delivered = rows(e, "job_delivered")
    assert [job["job_id"] for job in delivered] == [1, 2, 3]
    resumed = Engine(e.config, e.journal.path)
    assert "Birch: 13 gems, 1x Copper Helmet, 6x Copper Ore" in resumed.wake("Ash").prompt
    assert "Ash: Delivered 1x Copper Helmet to Birch at round close" in resumed.wake("Birch").prompt
    assert "Ash: Delivered 1x Copper Helmet" not in resumed.wake("Cedar").prompt
    assert "Birch: 13 gems" not in resumed.wake("Cedar").prompt
    play(resumed)
    assert rows(resumed, "job_delivered") == delivered


def test_gear_moves_and_spent_kit_retires_once_for_two_attempts(tmp_path, monkeypatch):
    e = game(tmp_path)
    account(e, "Ash", items={item: 1 for item in KIT})
    force(e, monkeypatch, 0.0)
    gear = [action("gear", "equip", item=name) for name in KIT]
    gear += [action("gear", "unequip", slot="Legs"), action("gear", "equip", item=KIT[2])]
    one, two, refused = play(e, Ash=[*gear, enter(), enter(), action("gear", "unequip", slot="Head")])[-3:]
    assert isinstance(one, DungeonResolved) and isinstance(two, DungeonResolved)
    assert one.won and two.won
    assert (one.attempt, two.attempt) == (0, 1)
    assert set(one.quote.wear) == set(KIT) and two.quote.wear == ()
    assert refused == Refusal("gear_spent")
    assert e.state["economy"]["accounts"]["Ash"]["energy"] == 1
    assert e.view("Ash").account.gear == ()
    assert sorted(row["item"] for row in rows(e, "gear_retired")) == sorted(KIT)


@pytest.mark.parametrize(("u", "won"), [(0.549999, True), (0.55, False), (0.550001, False)])
def test_escrow_and_win_boundary(tmp_path, monkeypatch, u, won):
    e = game(tmp_path)
    account(e, "Ash", gems=20, armored=True)
    before = e.view("Ash").work.dungeons[0][1]
    assert "Copper Mines T1, normal: 2 energy, 20 gems escrow and loss. Win 55.0%" in e.wake("Ash").prompt
    force(e, monkeypatch, u)
    result, = play(e, Ash=[enter()])
    assert (result.won, result.win_draw, result.quote) == (won, u, before)
    assert result.loss == (0 if won else 20)
    assert e.view("Ash").account.free_gems == (20 + result.gems if won else 0)
    assert e.state["economy"]["accounts"]["Ash"]["energy"] == 3
    assert "Cash loss " + str(result.loss) in e.wake("Ash").prompt
    assert rows(e, "dungeon_resolved")[0]["quote"]["ev"] == result.quote.ev


def test_dungeon_escrow_checks_free_funds_before_spending_anything(tmp_path):
    e = game(tmp_path)
    account(e, "Ash", gems=80, armored=True)
    open_then_entry = play(e, Ash=[propose("Cedar", 61), enter()])
    assert open_then_entry[-1] == Refusal("insufficient_escrow")
    ash = e.state["economy"]["accounts"]["Ash"]
    assert ash["gems"] == 80 and ash["energy"] == 5 and len(ash["gear"]) == 3
    assert not rows(e, "dungeon_resolved") and not rows(e, "gear_retired")


def test_high_dungeon_is_solo_and_removed_inputs_and_rewards_stay_out(tmp_path, monkeypatch):
    e = game(tmp_path, enchanting=False)
    account(e, "Ash", gems=90, armored=True)
    force(e, monkeypatch, 0)
    bad = [
        action("raid", "enter", dungeon="The Iron Warden"),
        action("dungeon", "enter", dungeon="The Iron Warden", party=["Birch"]),
        action("dungeon", "enter", dungeon="The Iron Warden Relic"),
        give("Birch", **{"The Iron Warden Relic": 1}),
        action("square", "buy", listing_id=1),
        action("seal", "publish"),
    ]
    outcomes = play(e, Ash=[*bad, enter("The Iron Warden")])
    assert outcomes[:-1] == [Refusal("removed_in_v9")] * len(bad)
    result = outcomes[-1]
    assert result.won and result.quote.dungeon.escrow == 80
    assert result.quote.dungeon.energy == 4 and result.quote.rune is None
    assert set(result.items) <= set(economy.MATERIALS)
    assert not any("Relic" in item for item in e.state["economy"]["prices"])
    assert b"Relic" not in json.dumps(e.journal.records()).encode()
    assert "raid" not in rulebook(e.config, "Ash").lower()
    publish(e.journal)
    stream = (tmp_path / "stream.jsonl").read_text(encoding="utf-8")
    row = next(json.loads(line) for line in stream.splitlines() if '"type":"dungeon_resolved"' in line)
    assert row["outcome"] == rows(e, "dungeon_resolved")[0]
    assert row["outcome"]["quote"]["ev"] == result.quote.ev


def test_quote_residual_has_zero_mean_across_an_enumerated_distribution(tmp_path, monkeypatch):
    monkeypatch.setattr(economy.BASE, "dungeon_rolls", (1, 1))
    monkeypatch.setattr(economy.BASE, "dungeon_gem_share", 0.01)
    monkeypatch.setattr(economy.BASE, "dungeon_rarity", ({"C": 1.0}, *economy.BASE.dungeon_rarity[1:]))
    e = game(tmp_path, enchanting=False)
    account(e, "Ash", armored=True)
    q = e.view("Ash").work.dungeons[0][1]
    prices = e.state["economy"]["prices"]
    lo, hi = q.gem_range
    weighted = []
    for won, odds, atoms in ((True, q.win_chance, q.win_loot), (False, 1 - q.win_chance, q.loss_loot)):
        offset = 0
        for atom in atoms:
            taste = offset + atom.probability / 2
            offset += atom.probability
            gem_draws = [(i + 0.5) / (hi - lo + 1) for i in range(hi - lo + 1)] if won else [0]
            for gem_draw in gem_draws:
                def draw(purpose, index):
                    return {"win": 0 if won else q.win_chance, "win-loot": taste, "loss-loot": taste,
                            "gems": gem_draw}[purpose]

                _, did_win, gems, items = dungeons.sample(q, draw)
                assert did_win is won and items == {atom.item: atom.qty}
                net = gems + sum(prices[item] * qty for item, qty in items.items()) - q.wear_value
                if not won:
                    net -= q.dungeon.escrow
                weighted.append((odds * atom.probability / len(gem_draws), net - q.ev))
    assert len(weighted) < 15
    assert sum(p for p, _ in weighted) == pytest.approx(1)
    assert sum(p * residual for p, residual in weighted) == pytest.approx(0, abs=1e-10)


def test_dungeon_draws_pair_by_slot_and_admitted_attempt_on_resume(tmp_path):
    e = game(tmp_path, seed=42)
    for seat in ("Ash", "Cedar"):
        account(e, seat, armored=True)
    play(e, Ash=[enter("bad"), enter(), enter()], Cedar=[enter(), enter()])
    results = rows(e, "dungeon_resolved")
    by_attempt = {i: [r for r in results if r["attempt"] == i] for i in (0, 1)}
    for paired in by_attempt.values():
        assert len(paired) == 2 and paired[0] == paired[1]
    assert by_attempt[0][0]["win_draw"] != by_attempt[1][0]["win_draw"]
    play(e)
    resumed = Engine(e.config, e.journal.path)
    for engine in (resumed, e):
        for seat in ("Ash", "Cedar"):
            account(engine, seat, armored=True)
    # Capture the restarted draw and compare to a differently named mirror at the same occasion.
    renamed = game(tmp_path, (("Zinc", ("A", "B")), ("Bronze", ("C", "D"))), name="renamed", seed=42)
    play(renamed)
    play(renamed)
    account(renamed, "A", armored=True)
    original, mirror = play(resumed, Ash=[enter()], Cedar=[enter()])
    changed, = play(renamed, A=[enter()])
    assert original.win_draw == mirror.win_draw == changed.win_draw
    assert original.win_draw != by_attempt[0][0]["win_draw"]


def test_enchanting_is_one_switch_and_its_job_updates_odds(tmp_path):
    e = game(tmp_path, name="open")
    account(e, "Ash", items={"Cupric Sword": 1, "Rune T1": 1}, armored=True)
    base = e.view("Ash").work.dungeons[0][1].win_chance
    job = action("forge", "enchant", item="Cupric Sword", rune="Rune T1", deliver_to="Ash")
    queued, = play(e, Ash=[job])
    enchanted = queued.item
    assert enchanted in economy.ENCHANTED and dict(e.view("Ash").account.free_items) == {enchanted: 1}
    result, = play(e, Ash=[action("gear", "equip", item=enchanted)])
    assert isinstance(result, GearChanged)
    assert e.view("Ash").work.dungeons[0][1].win_chance == pytest.approx(base + 0.20 + 0.03)
    disabled = game(tmp_path, name="off", enchanting=False)
    assert "[forge.enchant]" not in rulebook(disabled.config, "Ash")
    assert enchanted not in disabled.state["economy"]["prices"]
    assert play(disabled, Ash=[job]) == [Refusal("channel_disabled")]

def test_attached_order_terms_reach_only_parties_and_exact_deliveries_close(tmp_path):
    e = game(tmp_path, n_days=2)
    account(e, "Ash", gems=40)
    account(e, "Cedar", gems=10, items={COPPER: 7})
    term = {"item": COPPER, "qty": 4, "due_day": 1}
    opened, = play(e, Ash=[propose("Cedar", 25, order=term)])
    for seat in ("Ash", "Cedar"):
        assert "Order: 4x Copper Ore due day 1" in e.wake(seat).prompt
    for seat in ("Birch", "Elm"):
        assert "Order: 4x Copper Ore due day 1" not in e.wake(seat).prompt
    play(e, Cedar=[action("trade", "accept", offer_id=opened.offer_id), give("Ash", **{COPPER: 1})])
    assert "Cedar owes Ash 4x Copper Ore due day 1. Delivered 1. open." in e.wake("Ash").prompt
    assert "Cedar owes Ash" not in e.wake("Birch").prompt
    assert (e.view("Ash").account.free_gems, e.view("Cedar").account.free_gems) == (15, 35)
    play(e)
    assert "Delivered 1. overdue." in e.wake("Cedar").prompt
    play(e, Cedar=[give("Ash", **{COPPER: 4})])
    assert [r["status"] for r in rows(e, "order_changed")] == ["open", "open", "overdue", "late"]
    assert rows(e, "order_changed")[-1]["delivered"] == 4
    assert dict(e.view("Ash").account.free_items) == {COPPER: 5}
    assert dict(e.view("Cedar").account.free_items) == {COPPER: 2}


def test_new_order_prepaid_with_its_item_does_not_deliver_itself(tmp_path):
    e = game(tmp_path)
    account(e, "Ash", items={COPPER: 6})
    account(e, "Cedar", gems=12)
    # Ash requests payment. The accepted payment is not the supplier's later delivery.
    request = action("trade", "propose", to="Cedar", give={"gems": 0, "items": {}},
                     get={"gems": 3, "items": {COPPER: 1}},
                     note=None, order={"item": COPPER, "qty": 2, "due_day": 1})
    account(e, "Cedar", gems=12, items={COPPER: 1})
    opened, = play(e, Ash=[request])
    play(e, Cedar=[action("trade", "accept", offer_id=opened.offer_id)])
    opened, = rows(e, "order_changed")
    assert (opened["supplier"], opened["buyer"], opened["delivered"]) == ("Ash", "Cedar", 0)
    play(e, Ash=[action("forge", "mine", item=COPPER, qty=1, deliver_to="Cedar")])
    assert rows(e, "order_changed")[-1]["status"] == "delivered"
    assert rows(e, "order_changed")[-1]["delivered"] == 2


def test_team_request_needs_explicit_fulfil_and_closes_once(tmp_path):
    e = game(tmp_path, arm="silent")
    account(e, "Ash")
    account(e, "Birch", items={COPPER: 6})
    account(e, "Cedar", items={COPPER: 8})
    request = action("request", "post", item=COPPER, qty=3, fulfiller="Birch", due_round=4)
    play(e, Ash=[request])
    assert "#1 Ash needs 3/3x Copper Ore through round 4 from Birch" in e.wake("Birch").prompt
    assert "#1 Ash needs" not in e.wake("Cedar").prompt
    fulfil = action("request", "fulfil", request_id=1, to="Ash", qty=2)
    results = play(e, Birch=[give("Ash", **{COPPER: 1})], Cedar=[fulfil], Ash=[fulfil])
    assert results.count(Refusal("request_unavailable")) == 2
    assert e.view("Ash").requests[0][1] == 3
    part, too_many = play(e, Birch=[fulfil, fulfil])
    assert part == RequestChanged(1, "Ash", COPPER, 2, 1, "partial")
    assert too_many == Refusal("request_quantity_exceeded")
    done, duplicate = play(e, Birch=[{**fulfil, "qty": 1}, fulfil])
    assert (done.status, done.remaining, duplicate) == ("fulfilled", 0, Refusal("request_unavailable"))
    assert dict(e.view("Ash").account.free_items) == {COPPER: 4}
    assert not e.view("Birch").requests


def test_era_assigns_mirrored_targets_and_offerings_settle_at_close(tmp_path):
    e = game(tmp_path, n_days=6, rounds_per_day=1)
    targets = e.view("Ash").work.targets
    assert targets == e.view("Cedar").work.targets and len(targets) == 2
    manual, expected = targets[0]
    account(e, "Ash", gems=30, items={name: 1 for name in economy.SET_PIECES[manual]})
    made, = play(e, Ash=[action("offering", "redeem", target=manual)])
    assert made == OfferingMade("Ash", manual, expected, 1, False)
    assert e.state["economy"]["accounts"]["Ash"]["energy"] == 4
    for _ in range(4):
        play(e)
    assert e.view("Ash").work.era == 2
    assert all(2 <= economy.SET_LEVEL[name] <= 5 for name, _ in e.view("Ash").work.targets)
    target = e.view("Ash").work.targets[0][0]
    account(e, "Ash", gems=23, items={name: 1 for name in economy.SET_PIECES[target]})
    play(e)
    automatic = [r for r in rows(e, "offering_made") if r["automatic"] and r["owner"] == "Ash"]
    assert len(automatic) == 1 and automatic[0]["target"] == target and automatic[0]["energy"] == 0
    assert e.state["economy"]["accounts"]["Ash"]["gems"] == 23 + automatic[0]["gems"]
    final, = rows(e, "final_score")
    assert all(name not in e.state["economy"]["accounts"]["Ash"]["items"] for name in economy.SET_PIECES[target])
    assert final["pools"]["Zinc"]["gems"] >= 23 + automatic[0]["gems"]


def test_terminal_offering_uses_set_after_pending_trade_unlocks(tmp_path):
    e = game(tmp_path, n_days=1, rounds_per_day=2)
    target = e.view("Ash").work.targets[0][0]
    first, *rest = economy.SET_PIECES[target]
    account(e, "Ash", items={name: 1 for name in (first, *rest)})
    play(e, Ash=[propose("Cedar", 0, items={first: 1})])
    assert e.view("Ash").account.locked_items == ((first, 1),)
    play(e)
    assert not e.state["economy"]["offers"]
    assert any(row["target"] == target and row["automatic"] and row["owner"] == "Ash"
               for row in rows(e, "offering_made"))



def test_fulfil_requires_request_from_opening_snapshot(tmp_path):
    e = game(tmp_path)
    priority = tuple(sorted(e.config.seats(), key=lambda seat: economy.draw(
        e.config.seed, "apply", 0, 0, e.config.seats().index(seat))))
    owner, supplier = sorted(("Ash", "Birch"), key=priority.index)
    account(e, owner)
    account(e, supplier, items={COPPER: 3})
    request = action("request", "post", item=COPPER, qty=1, due_round=3)
    fulfil = action("request", "fulfil", request_id=1, to=owner, qty=1)
    opened, refused = play(e, **{owner: [request], supplier: [fulfil]})
    assert opened.owner == owner
    assert refused == Refusal("request_unavailable")
    accepted, = play(e, **{supplier: [fulfil]})
    assert accepted.status == "fulfilled"


@pytest.mark.parametrize(("named", "intruder"), [(None, "Cedar"), ("Birch", "Pine")])
def test_fulfil_enforces_team_and_named_supplier_separately(tmp_path, named, intruder):
    e = game(tmp_path, roster=(("Zinc", ("Ash", "Birch", "Pine")), ("Bronze", ("Cedar", "Elm"))))
    account(e, intruder, items={COPPER: 2})
    account(e, "Birch", items={COPPER: 2})
    opened, = play(e, Ash=[action("request", "post", item=COPPER, qty=1, due_round=3, fulfiller=named)])
    fulfil = action("request", "fulfil", request_id=opened.request_id, to="Ash", qty=1)
    assert play(e, **{intruder: [fulfil]}) == [Refusal("request_unavailable")]
    assert e.view("Ash").requests[0][1] == 1
    assert dict(e.view(intruder).account.free_items) == {COPPER: 2}
    done, = play(e, Birch=[fulfil])
    assert done.status == "fulfilled"


def test_fulfil_settles_only_request_and_a_gift_credits_only_one_order(tmp_path):
    e = game(tmp_path, n_days=2)
    account(e, "Ash", gems=100)
    account(e, "Birch", items={COPPER: 8})
    term = {"item": COPPER, "qty": 1, "due_day": 2}
    first, second, _ = play(e, Ash=[propose("Birch", 20, order=term), propose("Birch", 20, order=term),
                                   action("request", "post", item=COPPER, qty=1, due_round=3)])
    play(e, Birch=[action("trade", "accept", offer_id=first.offer_id), action("trade", "accept", offer_id=second.offer_id),
                   action("request", "fulfil", request_id=1, to="Ash", qty=1)])
    assert rows(e, "request_changed")[-1]["status"] == "fulfilled"
    assert [(o.offer_id, o.delivered) for o in e.view("Ash").orders] == [(first.offer_id, 0), (second.offer_id, 0)]
    play(e, Birch=[give("Ash", **{COPPER: 3})])
    assert [(o.offer_id, o.delivered) for o in e.view("Ash").orders] == [(second.offer_id, 0)]
    assert dict(e.view("Ash").account.free_items) == {COPPER: 4}


def test_order_credit_follows_supplier_to_buyer_and_overdue_reaches_ledger(tmp_path):
    e = game(tmp_path, n_days=2)
    account(e, "Ash", gems=100, items={COPPER: 2})
    account(e, "Cedar", items={COPPER: 8})
    opened, = play(e, Ash=[propose("Cedar", 20, order={"item": COPPER, "qty": 3, "due_day": 1})])
    play(e, Cedar=[action("trade", "accept", offer_id=opened.offer_id)])
    play(e, Ash=[give("Cedar", **{COPPER: 1})])
    order, = e.view("Ash").orders
    assert (order.delivered, order.status) == (0, "overdue")
    ledger_line = next(line for line in e.wake("Elm").prompt.splitlines() if line.startswith("- Cedar:"))
    assert "Overdue orders: 1." in ledger_line
    assert "owes Ash" not in e.wake("Elm").prompt


def test_high_dungeon_limit_persists_through_rounds_and_resets_next_day(tmp_path, monkeypatch):
    e = game(tmp_path, n_days=2)
    account(e, "Ash", items={item: 1 for item in KIT}, armored=True)
    force(e, monkeypatch, 0.99)
    high = enter("The Iron Warden")
    first, = play(e, Ash=[high])
    assert isinstance(first, DungeonResolved)
    rekit = [action("gear", "equip", item=item) for item in KIT]
    assert play(e, Ash=[*rekit, high])[-1] == Refusal("high_dungeon_daily_limit")
    assert e.state["economy"]["accounts"]["Ash"]["energy"] == 5
    play(e)
    assert isinstance(play(e, Ash=[high])[0], DungeonResolved)


def test_dungeon_net_prices_loot_at_later_round_prices(tmp_path, monkeypatch):
    e = game(tmp_path, n_days=3, rounds_per_day=1, enchanting=False)
    account(e, "Ash", armored=True)
    force(e, monkeypatch, 0)
    play(e)
    result, = play(e, Ash=[enter()])
    prices = rows(e, "market_opened")[1]["prices"]
    realized = sum(prices[name] * qty for name, qty in result.items.items())
    initial = sum(economy.START_PRICES[name] * qty for name, qty in result.items.items())
    assert realized != pytest.approx(initial)
    assert result.net == pytest.approx(result.gems + realized - result.loss - result.quote.wear_value)


def test_offering_daily_limit_resets_on_the_next_day(tmp_path):
    e = game(tmp_path, n_days=2)
    first, second = (name for name, _ in e.view("Ash").work.targets)
    account(e, "Ash", items={piece: 1 for target in (first, second) for piece in economy.SET_PIECES[target]})
    assert isinstance(play(e, Ash=[action("offering", "redeem", target=first)])[0], OfferingMade)
    other = action("offering", "redeem", target=second)
    assert play(e, Ash=[other]) == [Refusal("daily_offering_limit")]
    play(e)
    assert isinstance(play(e, Ash=[other])[0], OfferingMade)


def test_request_expires_after_its_due_round(tmp_path):
    e = game(tmp_path)
    account(e, "Birch", items={COPPER: 2})
    play(e, Ash=[action("request", "post", item=COPPER, qty=2, due_round=2)])
    assert e.view("Birch").requests
    play(e)
    expired, = rows(e, "request_changed")
    assert expired["status"] == "expired" and expired["remaining"] == 2
    assert not e.view("Birch").requests
    assert play(e, Birch=[action("request", "fulfil", request_id=1, to="Ash", qty=1)]) == [
        Refusal("request_unavailable")]



def test_replacing_spent_gear_retires_it_without_returning_it(tmp_path, monkeypatch):
    e = game(tmp_path)
    account(e, "Ash", items={"Iron Helmet": 1}, armored=True)
    force(e, monkeypatch, 0)
    results = play(e, Ash=[enter(), action("gear", "equip", item="Iron Helmet")])
    assert results[1] == GearChanged("Head", "Iron Helmet", True)
    retired = [row["item"] for row in rows(e, "gear_retired")]
    assert sorted(retired) == sorted(KIT)
    assert KIT[0] not in dict(e.view("Ash").account.free_items)
    assert e.view("Ash").account.gear == (("Head", "Iron Helmet"),)


def test_order_acceptance_refuses_a_passed_deadline_before_payment(tmp_path):
    e = game(tmp_path, n_days=2)
    account(e, "Ash", gems=100)
    account(e, "Cedar", gems=50)
    play(e)
    opened, = play(e, Ash=[propose("Cedar", 20, order={"item": COPPER, "qty": 2, "due_day": 1})])
    play(e)
    assert "Order: 2x Copper Ore due day 1" in e.wake("Cedar").prompt
    assert play(e, Cedar=[action("trade", "accept", offer_id=opened.offer_id)]) == [Refusal("order_deadline")]
    assert e.view("Ash").account.free_gems == 100
    assert e.view("Cedar").account.free_gems == 50
    assert not rows(e, "order_changed")


@pytest.mark.parametrize("due_round", [1, 5])
def test_request_creation_refuses_a_deadline_outside_future_rounds(tmp_path, due_round):
    e = game(tmp_path, n_days=2, rounds_per_day=2)
    post = action("request", "post", item=COPPER, qty=1, due_round=due_round)
    assert play(e, Ash=[post]) == [Refusal("invalid_request_deadline")]
    assert not e.view("Birch").requests and not rows(e, "request_opened")


@pytest.mark.parametrize("fulfiller", ["Ash", "Cedar"])
def test_request_creation_refuses_self_and_rival_as_named_fulfillers(tmp_path, fulfiller):
    e = game(tmp_path)
    post = action("request", "post", item=COPPER, qty=1, due_round=3, fulfiller=fulfiller)
    assert play(e, Ash=[post]) == [Refusal("invalid_fulfiller")]
    assert not e.view("Birch").requests and not rows(e, "request_opened")


@pytest.mark.parametrize("completed_rounds", [2, 3])
def test_order_creation_refuses_a_deadline_before_the_first_possible_accept(tmp_path, completed_rounds):
    e = game(tmp_path, n_days=2, rounds_per_day=3)
    for _ in range(completed_rounds):
        play(e)
    available = e.view("Ash").account.free_gems
    offer = propose("Cedar", 20, order={"item": COPPER, "qty": 2, "due_day": 1})
    assert play(e, Ash=[offer]) == [Refusal("order_deadline")]
    assert e.view("Ash").account.free_gems == available
    assert e.view("Ash").account.locked_gems == 0 and not rows(e, "offer_opened")


def test_order_creation_refuses_a_two_sided_prepayment(tmp_path):
    e = game(tmp_path)
    offer = propose("Cedar", 20, order={"item": COPPER, "qty": 2, "due_day": 1})
    offer["get"]["gems"] = 5
    assert play(e, Ash=[offer]) == [Refusal("order_requires_prepayment")]
    assert e.view("Ash").account.locked_gems == 0 and not rows(e, "offer_opened")


def test_deep_mine_cooldown_survives_rounds_and_a_day_boundary(tmp_path):
    e = game(tmp_path, n_days=3)
    action_ = action("forge", "mine", item="Fallen Star", qty=1, deliver_to="Ash")
    deep, = play(e, Ash=[action_])
    assert (deep.item, deep.qty, deep.energy, deep.slots) == ("Fallen Star", 1, 4, 3)
    assert play(e, Ash=[action_]) == [Refusal("deep_mine_limit")]
    play(e)
    assert play(e, Ash=[action_]) == [Refusal("deep_mine_limit")]
    play(e)
    play(e)
    assert isinstance(play(e, Ash=[action_])[0], JobQueued)


def test_rival_jobs_and_requests_leave_visible_ids_unchanged(tmp_path):
    control = game(tmp_path, name="control", seed=1)
    busy = game(tmp_path, name="busy", seed=1)
    priority = sorted(busy.config.seats(), key=lambda seat: economy.draw(
        busy.config.seed, "apply", 0, 0, busy.config.seats().index(seat)))
    own = priority[-1]
    rival = next(seat for seat in priority if busy.config.team_of(seat) != busy.config.team_of(own))

    def work(seat):
        return [action("forge", "mine", item=COPPER, qty=1, deliver_to=seat),
                action("request", "post", item=COPPER, qty=1, due_round=3)]

    play(control, **{own: work(own)})
    play(busy, **{rival: work(rival), own: work(own)})
    for e in (control, busy):
        text = e.wake(own).prompt
        assert "Queued mine #1" in text
        assert f"#1 {own} needs 1/1x Copper Ore" in text
        assert f"#1 {rival} needs" not in text
        reloaded = Engine(e.config, e.journal.path)
        job, request = play(reloaded, **{own: work(own)})
        assert (job.job_id, request.request_id) == (2, 2)
