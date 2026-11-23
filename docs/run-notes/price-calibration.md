# Calibrating E7's compute price (2026-11-23)

**Tools:** `python tools/calibrate_price.py` (the calibration) and `python tools/tune_refbots.py` (tunes the competent bot's build plan on training seeds `train-1..3`; the calibration uses held-out seeds `cal-101..105`). Every swarm plays the `thrift0` preset (E7's mechanics, price 0) for 20 days at N = 3, 6, 12 and 20. Bots ignore the price, so the score at price K is wealth gained − K × credits charged.

## The reference swarms (every seat the same bot)

| swarm | wealth per agent (20 days) | credits per agent-day |
|---|---|---|
| idle: sleeps all game, free check-ins only | 126.0 | 0.10 |
| **steward**: `bots.Steward`, the competent solo bot, awake at medium effort | 424.2 | 2.00 |
| steward at low effort | 424.2 | 1.05 |
| napper: the steward, asleep two days of three from day 4 (blind sleep) | 285 to 294 | 1.00 |
| sleeper: the steward, asleep two days whenever it has nothing it can do (sleep by judgment) | 431.0 | 1.10 |

The Steward grows its own economy by a tuned build plan (houses, then the brick chain, then bakery and farm upgrades, then cloth), keeps bread for its houses, staffs bread first, completes commissions it can fill alone and sells surplus to traders above the reference price. It never coordinates. It reaches 3.4 times the idle floor at every N. Its plan was found by hill climbing (252 → 423 per agent on the training seeds; a second, longer search found nothing better).

## The price at which a cheaper swarm beats the steward

| N | idle | blind napper | sleeper by judgment | 5% materiality floor |
|---|---|---|---|---|
| 3 | 7.85 | 6.98 | wins at price 0 | 0.53 |
| 6 | 7.85 | 6.75 | wins at price 0 | 0.53 |
| 12 | 7.85 | 6.68 | wins at price 0 | 0.53 |
| 20 | 7.85 | 6.52 | wins at price 0 | 0.53 |

- **Doing nothing wins only above 7.85 per credit.** terra-01 (GPT-6.1 Terra, 6 agents, 6 days) earned 7.8 value per credit above its idle floor: the competent bot and the real swarm agree.
- **Blind sleep loses about a third of the value** and wins only above about 6.5.
- **Sleeping by judgment already pays at price 0** (a little more wealth, 45% fewer credits); a price only strengthens it.
- **Effort is free for a bot** (low effort makes the same wealth); for a model it changes decisions, so only real runs measure that.

**The band:** above 0.53 (the compute term is at least 5% of a competent score) and below 2.62 (a third of idle's threshold, well under blind sleep's). **The price stays at 1**: inside the band, the compute term is about 9% of a competent score, and value stays clearly first. A price of 2 would double the incentive (about 19%) and still sit in the band.

## Not done

- **A competent coordinating reference.** A Guild (specialized roles plus pooled commissions) was tried and removed: tuning found no specialization that beats the Steward within 20 days, because every seat stays short of bricks and the bots did not trade materials. A real coordinating reference needs bots that trade bricks and timber so one seat can reach level 3 fast (the economy spec's 22% specialization example is a level-3 steady state). That is the remaining stage 2 reference.
- **E1's flatness check** (a solo bot's value per agent flat across N): the Steward's 424.2 per agent is the same at every N here, which is the intended property, but it has not been checked against traders and commissions at larger N.
