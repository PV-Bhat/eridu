# hydrogen-machines-01: first real run of the E10 machine core

**Setup:** `python tools/run_game.py --out runs/hydrogen-machines-01 --model gemini-4-hydrogen@medium --seats 5 --days 5 --preset machines --seed 1`, headless through `tools/hidden_launch.py`, commit `19cd232` on `e10-build`. The owner approved Hydrogen test runs of 5 days (2026-11-23). Pre-flight: agy with a fresh home per call and every tool denied.

**Result:** value 281, compute surplus 16 credits. The audit passes. The game played in 129 s. Bot baselines on the same seed and preset: Steward 230 (surplus 0), StewardMachine 230 (surplus 40).

**What the agents did with machines:**
- Four of five agents tried to save a machine on day 1. Two saves were refused for `invalid rule id 'staff_order'`: the agents used their own text as a rule `id`, which the engine assigns (`r1`, `r2`, ...). The refusal threw away the whole patch, including Agent-2's real rule that delivered spare bread to the first open bread order. Both agents saw the refusal in their next wake and did not try again.
- The rules that were saved only set staffing priority (three agents). Agent-5 used a same-day pause to override its own priority rule on two days.
- No agent made a signal, slept, used a wake rule or moved compute. Every agent woke every day; effort fell from medium to low by day 3.
- 16 refused actions, almost all deliveries to orders another agent had already filled the same day: the agents raced for the same order.

**Engine findings:** no crash, no audit mismatch, credits and goods reconcile. One usability problem: a rule `id` that is not an engine ID refuses the whole machine edit.
