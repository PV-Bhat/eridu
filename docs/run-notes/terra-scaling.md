# Scaling study, part 1: GPT-6.1 Terra at 3, 5, 10 and 20 agents

**Setup:** eight games of `gpt-6.1-terra@medium` on the castle preset, 100 days, seeds 1 and 2 at each group size,
on `e11-build` (engine unchanged since `dfae87a`; `cb69e00` only lifted the Terra test cap for approved games). The
owner approved the grid on 2026-11-27 ("yes"). It ran in three steps (3 and 5 agents, then 10, then 20), each
starting only after every game of the step before ended cleanly and passed its audit. Every audit passes and every
call was answered. Archives: `archive/games/terra-castle-*.zip`. Plan: `docs/proposals/scaling-study.md`.

![Terra scaling](terra-scaling.png)

## Results (day 100)
| Game | Agents | City score | Per agent | Buildings | Policies per agent | Failed firings | Wake items left out per wake |
|---|---|---|---|---|---|---|---|
| terra-castle-n3-01 | 3 | 11,213 | 3,737 | 29 | 17 | 6.1% | 0.0 |
| terra-castle-n3-02 | 3 | 24,522 | 8,174 | 35 | 25 | 13.2% | 0.0 |
| terra-castle-01 | 5 | 40,219 | 8,043 | 54 | 23 | 16.4% | 0.0 |
| terra-castle-02 | 5 | 24,631 | 4,926 | 45 | 25 | 9.9% | 0.0 |
| terra-castle-n10-01 | 10 | 45,269 | 4,526 | 89 | 22 | 17.5% | 2.8 |
| terra-castle-n10-02 | 10 | 54,152 | 5,415 | 107 | 24 | 17.0% | 2.8 |
| terra-castle-n20-01 | 20 | 55,960 | 2,798 | 183 | 24 | 17.7% | 13.3 |
| terra-castle-n20-02 | 20 | 75,375 | 3,768 | 218 | 20 | 24.1% | 13.5 |

Medians by size: per agent 6.0k (3), 6.5k (5), 5.0k (10), 3.3k (20); city score 18k, 32k, 50k, 66k; score per 1,000
model tokens (input plus output) 3.9, 4.0, 4.6, 3.7.

![Terra curves per agent](terra-scaling-curves.png)

## What the games show
- **Terra is below the compounding threshold at every size.** Growth stays at 2 to 4% a day (Sol and Neon: 7 to
  10%), it reaches one or two monuments (usually only the temple), and its programs are plain actions with few
  loops. A bigger swarm did not push it over: hypothesis 1 of the plan (swarm behaviour needs capability) holds for
  Terra.
- **The city grows with the swarm, but less than the swarm.** From 3 to 20 agents (6.7 times the agents) the median
  city score grows 3.7 times. Per agent it peaks at 3 to 5 agents and falls at 20, where both seeds sit below every
  smaller game but one.
- **Value per token stays flat** (3.7 to 4.6 points per 1,000 tokens): a bigger Terra swarm spends tokens in
  proportion to its size and gets no efficiency from it.
- **The coordination costs are visible.** Failed firings (mostly deliveries to orders another agent had already
  filled, and programs out of actions) rise from 6 to 16% at 3 and 5 agents to 17 to 24% at 10 and 20. The fixed wake
  size leaves out about 3 items per wake at 10 agents and 13 at 20: each agent sees less of a bigger city.
- **Seeds matter as much as size at small N**: at 3 and 5 agents the two seeds differ by up to 2.2 times, and the
  best size flips between seeds. The decline at 20 agents is the clearest effect in the grid.
- **Programs alone** keep growing linearly (to 38k to 340k by day 400); one 5-agent machine (seed 2) stops adding
  value at day 126.

## Caveats
Two seeds per size; Terra is one model below the threshold, so the result says nothing yet about models that compound
(Sol is next). At 3 agents the temple needs wine from every agent, which makes that size slightly different.
