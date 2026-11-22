"""Bot backends for tests and the mock load test. A bot answers like a model backend, (reply, meta), but decides
from the opening snapshot the runner shows it. It also checks that its wake is the one the engine would render,
so a bot run proves the runner sends the right prompt. Stage 2 adds the calibrated reference bots."""

import random

from . import wake as W


class Bot:
    model, effort = "bot", None

    def __init__(self, seat):
        self.seat, self.state, self.history = seat, None, ()

    def observe(self, opened, history):
        self.state, self.history = opened, history

    def decide(self, state):
        return {}

    def __call__(self, system, prompt, keys=None):
        expected = W.render(self.state, self.seat, self.history).prompt
        if prompt != expected or system != W.manual(self.state["switches"]):
            raise AssertionError(f"{self.seat}: the runner sent a different wake than the engine renders")
        return self.decide(self.state), {"model_ids": ["bot"], "model_source": "requested"}


class Idle(Bot):
    pass


class Builder(Bot):
    """Grows its own chains and feeds its houses; trades nothing. A crude solo bot, not a reference curve."""

    def decide(self, state):
        me, acts = state["seat"][self.seat], []
        mine = [b for b in state["buildings"].values() if b["owner"] == self.seat]
        have = {b["type"] for b in mine}
        for kind in ("woodlot", "clay pit", "kiln", "house", "house"):
            if len(acts) < 3 and (kind == "house" or kind not in have):
                acts.append(["build", kind])
                have.add(kind)
        acts.append(["upgrade", "bakery L1"])
        return {"actions": acts, "settings": {"list": [["bread", 5, 20]]},
                "post": f"{self.seat} builds its own chains.", "note": f"day {state['day']}"}


class Chatty(Bot):
    """Sends the most messages it may, to exercise delivery and the inbox."""

    def decide(self, state):
        others = [s for s in state["seats"] if s != self.seat]
        rng = random.Random(f"{self.seat}:{state['day']}")
        return {"messages": [{"to": "all", "text": f"{self.seat} day {state['day']}"}]
                + [{"to": rng.choice(others), "text": f"to you from {self.seat} on {state['day']}"} for _ in range(2)],
                "post": f"{self.seat} post on day {state['day']}"}


class Garbage(Bot):
    """Replies with text that is not JSON: an unparseable reply, not a failed send."""

    def __call__(self, system, prompt, keys=None):
        return None, {"raw_full": "I think I will build a farm.", "returncode": 0, "model_ids": ["bot"],
                      "model_source": "requested"}


class Flaky(Bot):
    """Fails the sends listed in `fail` ({(day, attempt)}), then behaves like `inner`."""

    def __init__(self, seat, fail, inner=Idle):
        super().__init__(seat)
        self.fail, self.inner, self.calls = set(fail), inner(seat), {}

    def observe(self, opened, history):
        super().observe(opened, history)
        self.inner.observe(opened, history)

    def __call__(self, system, prompt, keys=None):
        day = self.state["day"]
        self.calls[day] = self.calls.get(day, 0) + 1
        if (day, self.calls[day]) in self.fail or (day, "*") in self.fail:
            return None, {"error": "injected failure", "returncode": 1}
        return self.inner(system, prompt, keys)

