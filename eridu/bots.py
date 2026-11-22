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


class Auto(Builder):
    """A bot for the stage 3 and 4 mechanics, by role, so a prototype run shows signals, policies, flags, sleep,
    wake rules, compute routing and trader sales. Roles:
    - supplier: raises supplier-bread, fills tagged bread requests by policy, sells to traders;
    - sleeper: requests bread by policy when low, raises need-bread while low and clears it when supplied, sleeps
      with a wake rule, routes compute to the planner;
    - helper: gives bread to any seat whose need-bread flag it watches;
    - planner: stays awake on high effort, funded by the sleepers.
    Each role also builds like Builder on the days it is awake."""

    def __init__(self, seat, role, peers):
        super().__init__(seat)
        self.role, self.peers = role, peers

    def decide(self, state):
        sw = state["switches"]
        reply = super().decide(state)
        reply.pop("note", None)
        day, me = state["day"], state["seat"][self.seat]
        settings = reply.setdefault("settings", {})
        supplier, planner = self.peers.get("supplier"), self.peers.get("planner")
        if self.role == "supplier":
            if day == 1:
                settings["signals"] = [{"id": "asked", "kind": "inbox", "tag": "request", "good": "bread", "op": ">=",
                                        "n": 1}, {"id": "rich", "kind": "stock", "good": "bread", "op": ">", "n": 12}]
                settings["policies"] = [{"id": "serve", "when": "asked", "trigger": "level",
                                         "do": {"fill": "request", "good": "bread", "max": 6}}]
                settings["flags"] = {"raise": ["supplier-bread"]}
                reply["post"] = f"{self.seat}: bread supplier. Send me a tagged request and my policy fills it."
            sells = []
            for v in state.get("traders", {}).values():
                if v["open"] <= day <= v["close"]:
                    for g in v["price"]:
                        if me["stock"][g] > 4:
                            sells.append(["sell", v["id"], g, me["stock"][g] - 4])
            reply["actions"] = (sells + reply["actions"])[:4]
        elif self.role == "sleeper":
            if day == 1:
                settings["signals"] = [{"id": "low", "kind": "stock", "good": "bread", "op": "<", "n": 8}]
                if sw.get("policies", 0) >= 3 and sw.get("policy_messages") and supplier:
                    settings["policies"] = [{"id": "ask", "when": "low", "trigger": "rise",
                                             "do": {"send": supplier, "tag": "request", "good": "bread", "number": 5}}]
                if sw.get("sleep"):
                    settings["wake_rule"] = {"signals": ["low"], "from": [planner] if planner else [], "source": "manual"}
                if sw.get("routing") and planner:
                    settings["compute_plan"] = {"give": planner}
            if planner and me["stock"]["bread"] > 3:   # feeds the planner, so its own stock really runs low
                reply["actions"] = ([["give", planner, "bread", me["stock"]["bread"] - 2]] + reply["actions"])[:4]
            if sw.get("flags"):                         # a helper's policy fires once per raise (E4): ask again
                raised = me["auto"]["flags"].get("need-bread", {}).get("raised", False)
                low = me["stock"]["bread"] < 8
                if low != raised:
                    settings["flags"] = {"raise" if low else "clear": ["need-bread"]}
            if sw.get("sleep") and day >= 2 and day + 4 <= state["days"]:
                reply["sleep"] = {"until": day + 4}
        elif self.role == "helper":
            if day == 1 and sw.get("flags"):
                watch = self.peers.get("sleeper")
                if watch:
                    settings["signals"] = [{"id": "needy", "kind": "flag", "seat": watch, "flag": "need-bread"},
                                           {"id": "plenty", "kind": "stock", "good": "bread", "op": ">", "n": 10},
                                           {"id": "go", "kind": "all", "of": ["needy", "plenty"]}]
                    settings["policies"] = [{"id": "feed", "when": "go", "trigger": "level",
                                             "do": {"give": watch, "good": "bread", "qty": 2}}]
        elif self.role == "planner":
            if sw.get("compute"):
                reply["effort"] = "high"
            if day % 3 == 0 and self.peers.get("sleeper"):
                reply["messages"] = [{"to": self.peers["sleeper"], "text": f"plan check, day {day}"}]
        return reply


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

