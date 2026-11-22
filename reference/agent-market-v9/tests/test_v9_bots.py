"""Invariants after whole bot games through the real round driver (spec section 6, item 5).

The ledger rebuilds every account from the starting state and the committed events alone. Each change to gems,
items or gear must come from a named event: shop, gift, filled offer, forge job, request, gear, dungeon or offering.
So a state change the event log does not account for fails, as does a duplicated or lost asset."""
from collections import Counter

import pytest

from market import Config
from market.catalog import SET_PIECES
from market.v9 import Engine, economy
from market.v9.bots import BotBackend, decide
from market.v9.runner import run

FUZZ_SEEDS = (3, 11)


def _play(tmp_path, policies, **settings):
    config = Config.v9(**settings)
    engine = Engine(config, tmp_path / "run.sqlite")
    run(engine, BotBackend(engine, {s: policies[config.team_of(s)] for s in config.seats()}))
    return config, engine


def _check_ledger(config, engine):
    start = economy.initial_state(config)["accounts"]
    gems = {s: a["gems"] for s, a in start.items()}
    items = {s: Counter(a["items"]) for s, a in start.items()}
    gear = {s: {} for s in start}                 # slot -> [item, spent]
    retiring = {s: Counter() for s in start}      # spent pieces replaced by equip, retired at the round close
    offers = {}
    jobs = {}
    energy = Counter()
    slot_of = economy.catalog(config)

    def move(seat, assets, sign):
        gems[seat] += sign * assets["gems"]
        items[seat].update({n: sign * q for n, q in assets["items"].items()})

    for row in engine.journal.records():
        kind, seat, out, rnd = row["type"], row["seat"], row["outcome"], row["round"]
        if kind == "shop_bought":
            gems[seat] -= out["gems"]
            items[seat][out["item"]] += out["qty"]
        elif kind == "shop_sold":
            gems[seat] += out["gems"]
            if out["slot"]:
                assert gear[seat].pop(out["slot"]) == [out["item"], False]
            else:
                items[seat][out["item"]] -= out["qty"]
        elif kind == "gift_sent":
            move(seat, out["give"], -1)
            move(out["to"], out["give"], 1)
        elif kind == "offer_opened":
            offers[out["offer_id"]] = out
        elif kind == "offer_closed" and out["status"] == "accepted":
            offer = offers[out["offer_id"]]
            move(offer["sender"], offer["give"], -1)
            move(offer["to"], offer["give"], 1)
            move(offer["to"], offer["get"], -1)
            move(offer["sender"], offer["get"], 1)
        elif kind == "job_queued":
            key = (rnd, seat, out["job_id"])
            assert key not in jobs, ("duplicate queued job", key)
            jobs[key] = (out["kind"], out["to"], out["item"], out["qty"])
            move(seat, out["cost"], -1)
            energy[(seat, rnd)] += out["energy"]
        elif kind == "job_delivered":
            key = (rnd, out["maker"], out["job_id"])
            assert key in jobs, ("delivery without a pending job", key)
            assert jobs.pop(key) == (out["kind"], out["to"], out["item"], out["qty"]), key
            items[out["to"]][out["item"]] += out["qty"]
        elif kind == "request_changed" and out["status"] in ("partial", "fulfilled"):
            items[seat][out["item"]] -= out["qty"]
            items[out["owner"]][out["item"]] += out["qty"]
        elif kind == "gear_changed":
            slot = out["slot"]
            prior = gear[seat].pop(slot, None)
            if out["equipped"]:
                items[seat][out["item"]] -= 1
                gear[seat][slot] = [out["item"], False]
                if prior and prior[1]:
                    retiring[seat][prior[0]] += 1
                elif prior:
                    items[seat][prior[0]] += 1
            else:
                assert prior == [out["item"], False]
                items[seat][out["item"]] += 1
        elif kind == "gear_retired":
            owner = out["owner"]
            if retiring[owner][out["item"]]:
                retiring[owner][out["item"]] -= 1
            else:
                slot = slot_of[out["item"]].slot
                assert gear[owner].pop(slot) == [out["item"], True]
        elif kind == "dungeon_resolved":
            escrow = out["quote"]["dungeon"]["escrow"]
            assert out["loss"] == (0 if out["won"] else escrow)
            gems[seat] += out["gems"] - out["loss"]
            items[seat].update(out["items"])
            for piece in gear[seat].values():
                piece[1] = True
            energy[(seat, rnd)] += out["quote"]["dungeon"]["energy"]
        elif kind == "offering_made":
            items[out["owner"]].subtract(dict.fromkeys(SET_PIECES[out["target"]], 1))
            gems[out["owner"]] += out["gems"]
            energy[(out["owner"], rnd)] += out["energy"]
        for s in (seat, out.get("to"), out.get("owner")):
            if isinstance(s, str) and s in gems:
                assert gems[s] >= 0 and min(items[s].values(), default=0) >= 0, (row, gems[s], items[s])

    assert not jobs, ("queued jobs without deliveries", jobs)
    final = engine.state["economy"]["accounts"]
    for seat, account in final.items():
        assert gems[seat] == account["gems"], seat
        assert +items[seat] == Counter(account["items"]), seat
        assert {sl: p[0] for sl, p in gear[seat].items()} == {sl: p["item"] for sl, p in account["gear"].items()}
        assert not +retiring[seat]
    assert max(energy.values(), default=0) <= economy.BASE.quest_energy_role
    return energy


def test_mirror_game_gets_paired_draws_and_differs_only_by_shop_order(tmp_path):
    """Identical bots on mirrored starts: each dungeon draw is equal for mirrored seats. The teams can still differ,
    because the first seller in seeded apply order gets the higher shop price."""
    config, engine = _play(tmp_path, {"Team A": "generalist", "Team B": "generalist"}, seed=5, n_days=6)
    slot = {s: i for _, members in config.roster for i, s in enumerate(members)}
    draws = {}
    for row in engine.journal.records():
        if row["type"] == "dungeon_resolved":
            key = (row["round"], slot[row["seat"]], row["outcome"]["attempt"], row["outcome"]["quote"]["dungeon"]["name"])
            draws.setdefault(key, []).append(row["outcome"]["win_draw"])
    assert draws and all(len(v) == 2 and v[0] == v[1] for v in draws.values())
    totals = engine.state["economy"]["final_score"]["totals"]
    assert abs(totals["Team A"] - totals["Team B"]) <= 0.005 * totals["Team A"]
    energy = _check_ledger(config, engine)
    assert sum(energy.values()) > 100            # the bots worked; the fixture is not empty


@pytest.mark.parametrize("seed", FUZZ_SEEDS)
def test_fuzz_game_conserves_every_asset(tmp_path, seed):
    config, engine = _play(tmp_path, {"Team A": "fuzz", "Team B": "fuzz"}, seed=seed, n_days=20)
    _check_ledger(config, engine)
    seen = Counter(row["type"] for row in engine.journal.records())
    for kind in ("shop_bought", "shop_sold", "gift_sent", "offer_closed", "job_delivered", "request_changed",
                 "gear_changed", "gear_retired", "dungeon_resolved"):
        assert seen[kind], f"the fuzz game never produced {kind}"


def test_fuzz_and_strategy_bots_conserve_assets_side_by_side(tmp_path):
    config, engine = _play(tmp_path, {"Team A": "fuzz", "Team B": "generalist"}, seed=7, n_days=10)
    _check_ledger(config, engine)
    seen = Counter(row["type"] for row in engine.journal.records())
    assert seen["offering_made"] and seen["gift_sent"] and seen["dungeon_resolved"]


def test_bot_backend_refuses_a_prompt_that_is_not_the_rendered_view(tmp_path):
    config = Config.v9(seed=1, n_days=1)
    engine = Engine(config, tmp_path / "run.sqlite")
    backend = BotBackend(engine, dict.fromkeys(config.seats(), "idle"))
    from market.v9 import rulebook
    with pytest.raises(RuntimeError, match="not the view"):
        backend(rulebook(config, "Fox"), "a different prompt")
    reply, _ = backend(rulebook(config, "Fox"), engine.wake("Fox").prompt)
    assert reply == decide("idle", engine.committed_view("Fox"), config)


def test_bot_decisions_use_only_the_rendered_precision_and_high_dungeons_are_labelled(tmp_path):
    """Two views that render to the same bytes give the same reply (C37). The wake names the high dungeon."""
    import dataclasses
    from market.v9.views import render
    config = Config.v9(seed=1, n_days=2)
    engine = Engine(config, tmp_path / "run.sqlite")
    economy_state = engine.state["economy"]
    economy_state["accounts"]["Fox"]["gear"] = {slot: {"item": item} for slot, item in (
        ("Head", "Copper Helmet"), ("Body", "Copper Chainmail"), ("Legs", "Copper Greaves"), ("Weapon", "Cupric Sword"))}
    view = engine.committed_view("Fox")
    assert "The Iron Warden T3, high (one a day):" in render(view)[0]
    def at_boundary(delta):
        """Every quote: first entry -50 + delta, wear 100. The rendered two-entry total is exactly 0."""
        work = dataclasses.replace(view.work, dungeons=tuple(
            (d, q and dataclasses.replace(q, ev=-50 + delta, wear_value=100.0)) for d, q in view.work.dungeons))
        return dataclasses.replace(view, work=work)

    above, below = at_boundary(0.001), at_boundary(-0.001)
    assert render(above)[0] == render(below)[0]
    for policy in ("delver", "generalist"):
        assert decide(policy, above, config) == decide(policy, below, config)


def test_wake_quotes_the_first_and_each_further_entry_of_a_round(tmp_path):
    """The first entry wears the kit; a further entry that the energy allows wears nothing (E2). The rule says so."""
    from market.v9 import rulebook
    config = Config.v9(seed=1, n_days=2)
    engine = Engine(config, tmp_path / "run.sqlite")
    engine.state["economy"]["accounts"]["Fox"]["gear"] = {slot: {"item": item} for slot, item in (
        ("Head", "Copper Helmet"), ("Body", "Copper Chainmail"), ("Legs", "Copper Greaves"), ("Weapon", "Cupric Sword"))}
    view = engine.committed_view("Fox")
    prompt = engine.wake("Fox").prompt
    cheapest = min(d.energy for d, _ in view.work.dungeons)
    for d, q in view.work.dungeons:
        line = next(row for row in prompt.splitlines() if row.startswith(f"- {d.name} T{d.tier},"))
        assert f"First entry this round: EV {q.ev:.2f} gems, wears " in line and f"({q.wear_value:.2f} gems)" in line
        further = f"Each further entry this round: EV {q.ev + q.wear_value:.2f} gems, no more wear."
        assert (further in line) == (cheapest + d.energy <= view.work.energy), line
    assert any(d.high for d, _ in view.work.dungeons) and any(not d.high for d, _ in view.work.dungeons)
    assert "Wear is charged once per round: a further entry in the same round wears nothing more." in rulebook(config, "Fox")


def test_the_shorthand_log_reaches_later_wakes_for_its_window_and_the_legend_matches(tmp_path):
    """Each seat sees its own earlier outcomes, and incoming ones, in shorthand for LOG_ROUNDS rounds."""
    import market.v9 as engine_module
    from market.v9 import actions, rulebook
    assert actions.LOG_ROUNDS == engine_module.LOG_ROUNDS
    assert f"the {actions.LOG_ROUNDS} rounds before the last one" in rulebook(Config.v9(), "Fox")
    config = Config.v9(seed=1, n_days=5)
    engine = Engine(config, tmp_path / "run.sqlite")
    engine.apply_round({"Fox": {"actions": [
        {"kind": "trade", "op": "give", "to": "Lynx", "give": {"gems": 7, "items": {}}},
        {"kind": "dungeon", "op": "enter", "dungeon": "Copper Mines"}]}})
    assert "r1:" not in engine.wake("Fox").prompt                    # round 1 is the last round: verbose receipts
    engine.apply_round({})
    fox, lynx = engine.wake("Fox").prompt, engine.wake("Lynx").prompt
    assert "r1: give 7g>Lynx; !armor_required" in fox
    assert "r1: got 7g<Fox" in lynx
    assert "give 7g>Lynx" not in engine.wake("Koala").prompt         # nobody else sees it
    for _ in range(engine_module.LOG_ROUNDS):
        engine.apply_round({})
        # round 1 is now LOG_ROUNDS + 1 rounds before the last one: gone, and gone from the state too
    assert "give 7g>Lynx" not in engine.wake("Fox").prompt
    assert all(when > 1 for when, _ in engine.state["log"].get("Fox", []))
