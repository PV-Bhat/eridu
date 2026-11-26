# E11 round 1: the castle preset (program steps, castle levels 2 and 3, wine, library, monuments)

**Setup:** five games on `e11-build` at `dfae87a`, preset `castle` (guild halls plus everything in
`docs/e11-spec.md`), 5 agents, seed 1, medium effort, headless. The owner approved the list on 2026-11-26 ("Yes, run
both stages"): a 10-day Neon smoke test, then four 100-day games in parallel. Every audit passes, every day committed
on its first try, no absence check found a leak, and every model call was answered (no timeouts, no lost wakes).
Pre-flight isolation passed for every model. Archives: `archive/games/<run>.zip`.

Seed 1 is the same map and trader schedule as round 2's guild-hall games, so each model can be set beside its own
guild-hall game. Scores are not directly comparable across presets: the castle preset adds goods, buildings and
monuments. One game per setup cannot rank models (a second seed moved Sol by 193k in round 3).

## Stage 1: neon-castle-smoke-01 (10 days)
Score 864 at day 10 (Neon's guild-hall game: 737). 37 calls, all answered; no program refused at save. From day 1
Neon wrote the new steps: by day 10 its programs held 8 `if` and 7 `for` steps, and 12 firings recorded loop passes.

## Results (100 days)

| Run | Day 25 | Day 50 | Day 75 | Day 100 | Same model, guild halls (round 2/3) |
|---|---|---|---|---|---|
| astra-castle-01 | 4,457 | 29,065 | 127,666 | **989,621** | 1,988,022 |
| sol-castle-01 | 4,161 | 25,661 | 100,140 | **280,253** | 227,258 |
| neon-castle-01 | 4,356 | 20,494 | 64,419 | **158,130** | 506,586 |
| opus-castle-01 | 1,476 | 3,576 | 6,318 | **9,502** | 10,199 |

The StewardCastle bot reaches 53,725 on the same preset and seed.

| Run | Wakes | Score per wake | Policy firings | Failed | Policies per agent (day 100) | Largest wake (tokens) |
|---|---|---|---|---|---|---|
| astra-castle-01 | 333 | 2,971 | 10,846 | 2.0% | 34 (guild halls: 217) | 15,329 (37,388) |
| sol-castle-01 | 163 | 1,719 | 6,101 | 0.2% | 17 (37) | 8,897 (9,311) |
| neon-castle-01 | 126 | 1,255 | 2,822 | 2.3% | 13 (70) | 10,962 (18,240) |
| opus-castle-01 | 121 | 78 | 818 | 8.9% | 8 | 2,702 |

## Castle levels and monuments

| Run | Castle L1 / L2 / L3 (day) | Monuments (day completed) |
|---|---|---|
| astra-castle-01 | 26 / 29 / 34 | market 33, temple 38, church 42, tavern 45, town hall 46; 6 great houses (48 to 98); 6 watchtowers (75 to 98) |
| sol-castle-01 | 23 / 28 / 31 | market 32, temple 41, town hall 41, church 48, tavern 52; 5 great houses (56 to 88); 5 watchtowers (90 to 100) |
| neon-castle-01 | 20 / 24 / 30 | market 25, tavern 37, town hall 45, temple 48, church 53; 4 great houses (66 to 96); 2 watchtowers (84, 98) |
| opus-castle-01 | 42 / 51 / 66 | none |

## What the games show

- **The language upgrade did what it was for.** Astra's programs went from 217 policies per agent (hand-unrolled
  ladders) to 34, with 192 `for`, 249 `if`, 262 `let` and 110 `break` steps; Sol's from 37 to 17 (72 `try`); Neon's
  from 70 to 13 (195 `if`, 144 `try`). Failed firings fell: Astra 6.9% to 2.0%, Sol 7.1% to 0.2%. Prompts shrank with
  the programs: Astra's largest wake went from 37,388 to 15,329 tokens.
- **Every model except Opus took the whole castle path.** Castle level 3 by day 30 to 34; all five civic monuments;
  then the repeatable great houses and watchtowers even at doubling cost (Astra built six of each, its sixth copy
  costing 32 times the first). Opus reached castle level 3 on day 66 but built no monument and wrote almost no program
  steps (3 `if`, 1 `let`).
- **Scores moved both ways.** Sol scored more than its guild-hall game on the same map (280k against 227k). Astra and
  Neon scored less (989k against 1.99M; 158k against 507k): with monuments to build, they put fewer goods into the
  guild-hall loop (Astra had 39 guild halls on day 73 here, against 156 on day 80 before), and late repeatable
  monuments are sinks valued at cost plus 5%. Whether that trade is good for the game is a design question, not an
  engine fault: the audit reconciles every day.
- **The library was almost unused.** Only Neon published (Agent-1's `sell_wine`, from day 26, version 3), and no agent
  imported anything. Every model wrote its own code.
- **Prompt trimming.** From about day 40 Astra's own log ("Your log (last 3 days)") lost lines to the prompt budget
  because its programs acted so often; the caps (measured without the agent's own machine, `world_tokens`) were never
  close (largest 4,648 tokens, Neon).
- **Transport.** Astra's service was fast throughout (one-word calls of 5 s before the start; it ran with the 600 s
  launcher cut as a precaution and never needed it). No call failed in any game. Wall times: Opus 739 s, Astra 3,591 s,
  Sol 6,419 s, Neon 7,824 s, in parallel.

## Programs only after day 100 (added 2026-11-26)
![Score over time, log scale](e11-castle-round1-score.png)

`tools/machine_only.py` continues each finished game from its last state with every agent making no change, so only
the programs act (no model calls; it matches the full runner with Idle bots exactly on day 110). `tools/score_curves.py`
draws the chart. To day 400:

| Run | Day 100 (played) | Day 400 (programs only) | Gain per day, programs only | Buildings, day 100 to 400 |
|---|---|---|---|---|
| astra-castle-01 | 989,621 | 26,519,806 | about 85,000 | 4,968 to 5,253 |
| sol-castle-01 | 280,253 | 3,153,288 | about 9,700 | 503 to 503 |
| neon-castle-01 | 158,130 | 1,107,574 | about 3,100 | 237 to 237 |
| opus-castle-01 | 9,502 | 30,858 | about 61 | 55 to 55 |

Without agents every machine keeps producing and selling (Astra's fired about 150 policies a day, almost none
refused) but almost stops building: growth turns linear, and coin piles up. In play, the compounding (7 to 10% a day)
came from the agents turning income into new buildings. First day at each milestone in play: 1k on day 13 (Opus 18),
10k on day 35 to 37 (Opus never), 100k on day 72 (Astra), 75 (Sol), 87 (Neon).
