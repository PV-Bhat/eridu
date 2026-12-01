# opus-machines-02: Claude Opus 5.5, 20 days, on the v10 machine core

**Setup:** `python tools/run_game.py --out runs/opus-machines-02 --model claude-opus-5-5@medium --seats 5 --days 20 --preset machines --seed 1`, headless, commit `49526d7` on `e10-build` (the owner's objective and compute wording). The owner approved it on 2026-11-24 ("retry opus for 20 now"). Isolation probe before the run: no CLAUDE.md, memory, skills or tools in the seats' context.

**Result:** value 1526, compute surplus 111 credits, audit ok, played in 250 s. Bots on the same seed, preset and code: Steward 2115 (surplus 0), StewardMachine 2115 (surplus 190).

**Compute:** 66 of 100 possible wakes: 43 at low effort, 23 at medium, none at high. Agent-1 woke every day; the others slept in scheduled stretches of 1 to 5 days from day 5 and woke on schedule. No credits were moved between agents.

**Machines:** four of five agents saved rules, from day 7: deliver furniture or cloth to the first open order, sell clay to traders, and a staffing switch with an `else` branch. Rules fired 19 times (deliveries and two trader sales); 4 firings were refused because another seat had filled the order first. No agent made a signal, used a lookup or set a wake rule.

**Refusals:** 18 refused actions, almost all deliveries to an order another seat had already filled the same day, by hand and by rule. This is the same race seen in the two 5-day runs.

**Reading:** with 20 days Opus did automate (deliveries and sales) and used rotating sleep, but stayed about 28% below the bots on value and below the machine bot on surplus. It never used high effort or signals. Why the value is lower is not analysed yet.
