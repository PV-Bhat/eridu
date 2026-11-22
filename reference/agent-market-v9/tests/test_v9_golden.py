"""Golden prompts (spec section 6, item 6): the exact rulebook and wakes a model sees in each arm.

A change to any prompt byte fails here. Review the diff, then regenerate on purpose:

    python tests/test_v9_golden.py --update
"""
import sys
import tempfile
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from market import Config  # noqa: E402
from market.v9 import Engine, rulebook  # noqa: E402
from market.v9.bots import BotBackend  # noqa: E402
from market.v9.runner import run  # noqa: E402

GOLDEN = Path(__file__).resolve().parent / "fixtures" / "v9_golden"
ARMS = ("open", "no-dm", "silent")
SEAT = "Fox"


def prompts(arm):
    """The rulebook, the first wake, and a busy wake after two days of fuzz and strategy bots."""
    config = Config.v9(seed=1, n_days=3, arm=arm)
    with tempfile.TemporaryDirectory() as tmp:
        engine = Engine(config, Path(tmp) / "run.sqlite")
        first = engine.wake(SEAT).prompt
        busy_engine = Engine(Config.v9(seed=1, n_days=3, arm=arm), Path(tmp) / "busy.sqlite")
        policies = {s: "fuzz" if i % 2 else "matched-generalist" for i, s in enumerate(config.seats())}

        class TwoDays(BotBackend):
            def __call__(self, system, prompt, keys=None):
                if self.engine.round >= 2 * config.rounds_per_day:
                    raise KeyboardInterrupt
                return super().__call__(system, prompt, keys)

        with pytest.raises(KeyboardInterrupt):
            run(busy_engine, TwoDays(busy_engine, policies))
        busy = busy_engine.wake(SEAT).prompt
        del engine, busy_engine
    return {"rulebook": rulebook(config, SEAT), "wake-first": first, "wake-day3": busy}


def path(arm, name):
    return GOLDEN / f"{arm}.{name}.txt"


@pytest.mark.parametrize("arm", ARMS)
def test_prompts_match_the_reviewed_golden_files(arm):
    for name, text in prompts(arm).items():
        golden = path(arm, name)
        assert golden.exists(), f"missing {golden}: run python tests/test_v9_golden.py --update and review it"
        assert text == golden.read_text(encoding="utf-8"), (
            f"{golden.name} changed. Review the diff, then run python tests/test_v9_golden.py --update")


def test_the_busy_wake_shows_the_channels_its_arm_allows():
    busy = {arm: prompts(arm)["wake-day3"] for arm in ARMS}
    assert "Messages to you: not in this game." not in busy["open"]
    assert "Messages to you: not in this game." in busy["no-dm"] and "Messages to you: not in this game." in busy["silent"]
    assert "fuzz" in busy["open"] and "fuzz" in busy["no-dm"]          # bot texts reach the board and statuses
    assert "fuzz" not in busy["silent"]


def test_the_manual_states_what_play_does():
    """Each number in the game manual against a played game: length, energy, slots, dungeon costs and era starts."""
    import re
    config = Config.v9(seed=2, n_days=7)
    text = rulebook(config, SEAT)
    days, rounds = map(int, re.search(r"lasts (\d+) days? of (\d+) rounds", text).groups())
    energy, slots = map(int, re.search(r"has (\d+) energy and (\d+) forge slots", text).groups())
    normal, high = map(int, re.search(r"a normal dungeon (\d+) energy, a high dungeon (\d+)", text).groups())
    eras = [int(d) for d in re.findall(r"\d+", re.search(r"starting on (days? [\d, and]+)\.", text).group(1))]
    window = int(re.search(r"average of up to the last (\d+) daily closing prices", text).group(1))
    seen = []
    with tempfile.TemporaryDirectory() as tmp:
        engine = Engine(config, Path(tmp) / "run.sqlite")

        class Spy(BotBackend):
            def __call__(self, system, prompt, keys=None):
                view = self.engine.committed_view(SEAT)
                if system.startswith(f"You are {SEAT} on "):
                    seen.append((view.header[2], view.header[3], view.work.energy, view.work.slots,
                                 tuple(name for name, _ in view.work.targets), {d.high: d.energy for d, _ in view.work.dungeons}))
                return super().__call__(system, prompt, keys)

        run(engine, Spy(engine, dict.fromkeys(config.seats(), "idle")))
        closes = len(engine.state["economy"]["closes"])
        del engine
    assert days * rounds == config.last_round == len(seen)
    assert {(e, s) for *_, e, s, _, _ in seen} == {(energy, slots)}
    assert all(costs == {False: normal, True: high} for *_, costs in seen)
    changes = [day for (_, day, _, _, targets, _), (_, _, _, _, before, _) in zip(seen[1:], seen) if targets != before]
    assert [1, *changes] == eras
    assert closes == window


if __name__ == "__main__":
    if "--update" in sys.argv:
        GOLDEN.mkdir(parents=True, exist_ok=True)
        for arm in ARMS:
            for name, text in prompts(arm).items():
                path(arm, name).write_text(text, encoding="utf-8", newline="")
                print("wrote", path(arm, name))
