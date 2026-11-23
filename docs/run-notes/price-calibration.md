# Calibrating E7's compute price (first attempt, 2026-11-23)

**Tool:** `python tools/calibrate_price.py`. Every swarm plays the `thrift0` preset (E7's mechanics, price 0) for 20 days on 5 held-out seeds at N = 3, 6, 12 and 20. Bots ignore the price, so the score at price K is wealth gained − K × credits charged.

## Result: the existing bots cannot set the price

| swarm (every seat the same bot) | wealth per agent (20 days) | credits per agent-day |
|---|---|---|
| idle: sleeps all game, free check-ins only | 126.0 | 0.10 |
| builder: `bots.Builder`, awake, medium effort | 73.0 | 2.00 |
| builder_low: the same play at low effort | 73.0 | 1.05 |
| napper: the builder's play, asleep two days of three from day 4, no policies | 73.0 | 1.00 |

The same at every N; the five seeds give identical results (these bots make no random choice).

- **The idle swarm beats the builder at price 0.** `bots.Builder` is "a crude solo bot, not a reference curve" (its docstring): its houses eat bread and its buildings cost upkeep, so it ends below the idle floor of 126 per agent (economy spec, section on the idle floor). The bound "idle never wins" is therefore negative and meaningless with it.
- **Blind sleep costs this bot nothing**, because after its first builds its daily actions add no value. So the napper's bound (value lost per credit saved) is 0.
- **Effort is free for a bot.** builder_low matches the builder's wealth at about half the credits. For a model, effort changes the quality of decisions; only real runs can show what thinking less costs.

## The one real data point

terra-01 (GPT-6.1 Terra, 6 agents, 6 days, `full` preset): wealth gained 524 with 47 credits charged. The idle swarm over the same 6 days and N gains 252 with 12 credits. So Terra's swarm earned about **7.8 value per extra credit** over doing nothing. A price of 1 is far below the point where idleness would beat that swarm, and the compute term would have been 47 of 524 (9%).

## What is needed

The competent reference swarms that E1 and stage 2 already call for: a solo bot with no coordination that clearly beats the idle floor (it builds chains that pay, staffs them, upgrades when it pays back in time, and delivers commissions), and a competent coordinating bot (trades, policies and sleep). With them, the bounds are:

- idle never wins: K well below (W_competent − W_idle) / (C_competent − C_idle);
- blind sleep does not pay: K below the value a competent swarm gives up per credit when it sleeps without policies;
- structure pays: a policy-and-sleep swarm beats the awake competent swarm at the chosen K;
- the price matters: the compute term is at least 5% of the competent swarm's score.

Until then, the price stays at the provisional 1, and no claim about thrift rests on it.
