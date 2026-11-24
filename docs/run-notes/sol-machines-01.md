# sol-machines-01: GPT-6.2 Sol, stopped at day 20 of 100

**Setup:** `python tools/run_game.py --out runs/sol-machines-01 --model gpt-6.2-sol@medium --seats 5 --days 100 --preset machines --seed 1`, headless, code `49526d7` (the owner's objective wording; the viewer commit after it does not change the engine). The owner approved the 100-day run on 2026-11-24, then stopped it after day 20: the manual does not yet tell agents what machines make possible, so longer runs would not test that. The game can be continued with `--extend`.

**Result at day 20:** value 2931, compute surplus 26, audit ok. Same seed, preset and length: Steward bot 2115, StewardMachine bot 2115 (surplus 190), Opus 5.5 1526 (surplus 111).

**Behaviour:** 95 of 100 possible wakes (Sol almost never slept). 42 machine edits and 100 rule firings: private automation of deliveries, sales and staffing. No signals, lookups or compute transfers. 78 refused actions, mostly agents delivering to orders another agent had filled the same day.
