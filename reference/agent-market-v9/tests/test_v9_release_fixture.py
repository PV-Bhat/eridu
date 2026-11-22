"""A short scripted bot game with every v9 event type."""

from market import Config
from market.catalog import SET_PIECES
from market.v9 import Engine, runner
from market.v9.bots import BotBackend

ROSTER = (("A", ("Fox", "Lynx")), ("B", ("Panda", "Owl")))


def action(kind, op, **fields):
    return dict(kind=kind, op=op, **fields)


def assets(gems=0, **items):
    return dict(gems=gems, items=items)


def message(to, text):
    return action("message", "send", to=to, text=text, reply_to=None)


def recorded_game(path):
    config = Config.v9(seed=1, n_days=2, roster=ROSTER, enchanting=True)
    eng = Engine(config, path / "run.sqlite")
    base = BotBackend(eng, dict.fromkeys(config.seats(), "idle"))
    fox_targets = [name for name, _ in eng.view("Fox").work.targets]
    ordinary, terminal = fox_targets
    fox = eng.state["economy"]["accounts"]["Fox"]
    fox["items"].update(dict.fromkeys((*SET_PIECES[ordinary], *SET_PIECES[terminal]), 1))
    fox["items"]["Copper Helmet"] = fox["items"].get("Copper Helmet", 0) + 1
    lynx = eng.state["economy"]["accounts"]["Lynx"]
    lynx["items"].update(dict.fromkeys(SET_PIECES["Copper"], 1))

    def backend(system, prompt, keys=None):
        reply, meta = base(system, prompt, keys)
        seat = system.splitlines()[0].removeprefix("You are ").rsplit(" on ", 1)[0]
        view = eng.view(seat)
        rnd = eng.round + 1
        meta["seconds"] = (rnd - 1) * 4 + config.seats().index(seat) + 1
        if (rnd, seat) == (2, "Panda"):
            return None, {**meta, "error": "mock failure", "returncode": 1}
        if (rnd, seat) == (6, "Owl"):
            return None, {**meta, "error": "mock timeout", "timed_out": True}
        actions = reply["actions"]
        if (rnd, seat) == (1, "Fox"):
            reply["memory"] = "A private note."
            actions += [
                action("offering", "redeem", target=ordinary),
                action("status", "set", scope="global", text="Market day"),
                action("board", "post", type="note", text="Forge plan"),
                message("team", "Team plan"), message(["Lynx", "Panda"], "Mixed audience"),
                action("request", "post", item="Copper Ore", qty=1, due_round=4),
                action("trade", "propose", to="Panda", give=assets(**{"Copper Helmet": 1}), get=assets(70), note="Trade note"),
                action("shop", "sell", item="Copper Ore", qty=1),
            ]
        elif (rnd, seat) == (1, "Lynx"):
            actions += [action("gear", "equip", item=item) for item in SET_PIECES["Copper"]]
            actions += [action("dungeon", "enter", dungeon="Copper Mines"),
                        action("forge", "mine", item="Copper Ore", qty=1, deliver_to="Lynx")]
        elif (rnd, seat) == (1, "Panda"):
            actions += [
                action("trade", "give", to="Fox", give=assets(2)),
                action("trade", "propose", to="Fox", give=assets(4), get=assets(), note=None,
                       order={"item": "Copper Ore", "qty": 2, "due_day": 2}),
                action("shop", "buy", listing_id=view.market.listings[0][0]),
            ]
        elif (rnd, seat) == (1, "Owl"):
            actions += [message(["Panda"], "Rival team internal DM")]
        elif (rnd, seat) == (2, "Fox"):
            incoming = next(o for o in view.offers if o.to == seat)
            actions += [action("trade", "accept", offer_id=incoming.offer_id),
                        action("board", "delete", post_id=view.board[0].post_id), {"kind": "invalid", "op": "x"}]
        elif (rnd, seat) == (2, "Lynx"):
            req, _ = view.requests[0]
            actions += [action("request", "fulfil", request_id=req.request_id, to=req.owner, qty=1)]
        elif (rnd, seat) == (3, "Panda"):
            incoming = next(o for o in view.offers if o.to == seat)
            actions += [action("trade", "accept", offer_id=incoming.offer_id)]
        elif (rnd, seat) == (5, "Fox"):
            actions += [message(["Owl"], "Terminal timeout")]
        return reply, meta

    runner.run(eng, backend)
    return eng
