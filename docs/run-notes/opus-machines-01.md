# opus-machines-01: Claude Opus 5.5 on the E10 machine core

**Setup:** `python tools/run_game.py --out runs/opus-machines-01 --model claude-opus-5-5@medium --seats 5 --days 5 --preset machines --seed 1`, headless, commit `03a6b47` on `e10-build`. The owner approved this run on 2026-11-24. Isolation probe before the run: the seats saw no CLAUDE.md, memory, skills or tools. Claude Code still adds the account email and an environment block (date, OS, a temp folder named `eridu-...`); removing them needs API-key bare mode.

**Result:** value 223, compute surplus 31 credits, audit ok, played in 68 s. Same seed and preset: Hydrogen 281 (surplus 16), Steward bot 230 (0), StewardMachine bot 230 (40).

**What the agents did:**
- No agent saved a machine, made a signal or used a lookup.
- Three agents slept from day 2 to day 5 on day 1 ("Sleeping to save compute"), and a fourth from day 3. Their farms and bakeries kept running while they slept. All four woke on schedule on day 5.
- Agent-2 woke every day at low effort and did the building: a joinery, houses, a flax field and a weavery, and asked the others by broadcast to supply cloth and bread for the castle orders. Agent-4 built a joinery and houses before sleeping.
- 3 refused actions on day 5: three agents delivered bread to the same order.

**Reading:** Opus saved compute by sleeping, not by automating, and lost some value against the bots. In a 5-day game a machine costs more to set up than it returns, so neither model used one. A longer game is needed to test whether models build machines.
