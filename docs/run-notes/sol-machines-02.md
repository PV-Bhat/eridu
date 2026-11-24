# sol-machines-02: GPT-6.2 Sol, 100 days, the language manual

**Setup:** `python tools/run_game.py --out runs/sol-machines-02 --model gpt-6.2-sol@medium --seats 5 --days 100 --preset machines --seed 1`, headless, code `62fa18d` on `e10-build` (the manual built around the language, policies and the wake policy, 3 shared + 2 policy-only actions, the manual not counted toward the wake ceiling). The owner approved it on 2026-11-24 ("start with a sol game that runs to 100"). Seats used the isolated Codex home (no AGENTS.md). It ran in parallel with neon-machines-01 from day 6.

**Resume:** Agent-3 lost its wakes on days 64 and 65 to the 150 s Codex timeout (its wakes took 109-130 s; it had the largest program, about 9,200 tokens of wake). With the owner's yes, the run was stopped right after day 71 committed and resumed with a 300 s timeout through a launcher (`tools/run_with_codex_timeout.py`, which sets the timeout at start). The source files were unchanged, because the journal fingerprint hashes `eridu/llm.py`; the timeout only decides when a wake counts as failed, and the audit replays from the recorded attempts. The 300 s timeout is in code on `e10-next`.

**Result:** score **222,801**, compute surplus **785** credits. The audit passes. Archive: `archive/games/sol-machines-02.zip` (the full export with prompts and replies, and the run log).

| Day | 10 | 20 | 50 | 100 |
|---|---|---|---|---|
| Score | 808 | 2,987 | 30,708 | 222,801 |

The bots on the same preset reach 2,050 at day 20 and 11,650 at day 100 (`bot-baselines-3plus2.md`). The earlier Sol run on the old manual had 2,931 at day 20 with 95 of 100 wakes.

**How it played:**
- 120 wakes in 100 days (62, 20, 22 and 16 by quarter): 99 at medium, 21 at low, none at high. Most sleep was scheduled ("sleep until day X"); few wakes came from wake policies.
- 219 program edits (22 refused at save), 2,910 policy firings, 85 messages, no compute moved, no lookups.
- 365 buildings at day 100, 333 of them at level 3; 152 houses. Sol spread wide early (many level-1 buildings) and upgraded later.
- Cross-agent programs: 40 reads of another agent's signal over the game, mostly one cloth supply link (Agent-2 gives Agent-5 cloth when Agent-5's `need_cloth` is on, keeping back what the open castle order still needs). Programs were mostly private.

**Failed firings: 416 of 2,910 (14%).** No actions left 204, a broken signal 81, an order already filled by another agent 73, other 34, could not afford 22. The broken-signal failures were one agent's computed signal `construction_choice`, which applied `not` to an integer: it saved without complaint and failed every day from day 20 until its owner woke on day 25 and fixed it. The type check on `e10-next` refuses that at save; the error wake would have woken the owner on day 21.

**Transport:** 5 timed-out attempts, 2 wakes lost (Agent-3, days 64 and 65), none after the resume.
