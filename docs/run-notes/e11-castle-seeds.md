# E11 castle preset: seed 2 (wave 1) and Hydrogen (seeds 1 and 2)

**Setup:** six games on `e11-build` at `33cfd52` (engine unchanged since round 1's `dfae87a`), preset `castle`,
5 agents, medium effort, 100 days, headless. The owner approved wave 1 on 2026-11-26 ("wave 1 only": Astra, Sol, Neon
and Opus on seed 2) and the Hydrogen pair ("Start both now", then "let it continue and queue instead": they started
after wave 1). A 5-day Hydrogen check on the castle preset (`hydrogen-castle-smoke-01`, under the standing
pre-approval for 5-day Hydrogen tests) ran first: 22 wakes, all accepted, audit passes. Pre-flight: the castle
delivery check passed and every model passed its isolation check. Every audit passes. Archives:
`archive/games/<run>.zip`.

![Score over time by model, log scale](e11-castle-seeds-score.png)

## Results
Milestone days are the first day the score reached it; in brackets, reached only by the programs-only continuation
(`tools/machine_only.py`, day 400).

| Run | Day 100 | 10k | 100k | 1M | Programs only, day 400 |
|---|---|---|---|---|---|
| astra-castle-01 | 989,621 | 35 | 72 | (101) | 26,519,806 |
| astra-castle-02 | 349,538 | 37 | 78 | (130) | 12,967,576 |
| sol-castle-01 | 280,253 | 37 | 75 | (175) | 3,153,288 |
| sol-castle-02 | 333,043 | 32 | 69 | (167) | 3,357,467 |
| neon-castle-01 | 158,130 | 37 | 87 | (366) | 1,107,574 |
| neon-castle-02 | 175,652 | 37 | 87 | (257) | 1,739,093 |
| hydrogen-castle-01 | 117,512 | 42 | 95 | not by 400 | 911,031 |
| hydrogen-castle-02 | 28,591 | 65 | (218) | not by 400 | 210,008 |
| opus-castle-01 | 9,502 | (105) | not by 400 | not by 400 | 30,858 |
| opus-castle-02 | 6,352 | (181) | not by 400 | not by 400 | 20,255 |

| New run | Wakes | Failed firings | Policies per agent | Monuments | Model tokens |
|---|---|---|---|---|---|
| astra-castle-02 | 294 | 1.3% | 35 | 5 civic, 5 great houses, 5 watchtowers | 10.4M |
| sol-castle-02 | 150 | 0.3% | 16 | 5 civic, 6 great houses, 5 watchtowers | 5.6M |
| neon-castle-02 | 135 | 3.6% | 17 | 5 civic, 4 great houses, 3 watchtowers | 5.7M |
| hydrogen-castle-01 | 222 | 30.8% | 28 | 5 civic, 4 great houses | 7.2M |
| hydrogen-castle-02 | 256 | 8.2% | 11 | market, tavern, temple, town hall | 7.3M |
| opus-castle-02 | 127 | 9.3% | 8 | none (castle level 1) | 2.3M |

## What the games show
- **Milestone days agree across seeds where day-100 scores do not.** Astra's two seeds differ almost threefold at day
  100 (990k against 350k) but reach 10k on day 35 and 37 and 100k on day 72 and 78. Sol (100k on day 75 and 69) and
  Neon (87 and 87) are as close. The order by days to 100k is Sol, Astra, Neon, Hydrogen, Opus on both seeds, but
  Astra and Sol overlap.
- **The clear separation is the compounding loop.** Astra, Sol and Neon built every civic monument and repeatable
  copies on both seeds. Hydrogen is in between and varies with the seed (118k against 29k; 4 monuments on seed 2).
  Opus stays under 10k on both seeds and builds no monument.
- **Without agents every machine grows linearly** (dashed lines), as in round 1: the programs produce and sell but
  almost stop building.
- **Hydrogen's programs race for orders.** On seed 1, 30.8% of its firings failed, nearly all deliveries to orders or
  castle levels another agent had already filled ("needs no more cloth"). Its programs do not check what an order
  still needs before delivering.
- **The library is published to, never imported.** Neon published three sellers on day 31 of seed 2 and updated them
  14 times (`sell_wine` to version 8); no agent in any game imported an entry.
- **Opus** used 2.3M tokens for 6,352 points; Hydrogen seed 2 used 7.3M for 28,591; Sol seed 2 used 5.6M for 333,043.

## Incidents
- **Astra's Codex service stalled** (about half its calls hung for about 600 s on days 1 to 15; round 1 had none).
  Claude restarted the game with a 240 s call cut, then went back to 600 s: under 240 s day 3 needed all three of
  its tries (calls that finish near 590 s failed instead). Each restart resumed the same journal; `APPROVAL.txt`
  records both, and the logs of each part are in the archive. From about day 16 the service was fast again. Sol had
  one 300 s timeout (day 15), retried within the day.
- **The Hydrogen pair** first started at 09:42 and was stopped within a minute on the owner's "let it continue and
  queue instead", before either committed a day; those journals are kept in `runs/_stopped/` (not archived). The
  queued games started at 11:56. The launcher first wrote "seed 2" into hydrogen-castle-01's `APPROVAL.txt`; the
  journal is seed 1, and the file now says so with a note.

## Fable 5.2 (seed 1), added later 2026-11-26
`fable-castle-01` (claude-fable-5-2@medium, castle, seed 1, 100 days), on the owner's "I think you just run a real
game with fable". Audit passes; 119 wakes, all answered; 1,036 s.

| Run | Day 100 | 1k | 10k | 100k | Programs only, day 400 | Failed firings | Policies per agent | Monuments |
|---|---|---|---|---|---|---|---|---|
| fable-castle-01 | 32,109 | 13 | 52 | (247) | 171,870 | 14.0% | 14 | market, town hall, 2 watchtowers (castle level 3) |

Fable sits between Opus and Hydrogen on seed 1: it reached castle level 3 but built no church, temple or tavern, and
wrote mostly plain actions (48 `deliver`, 17 `upgrade`; 14 `try`, 12 `if`, 6 `for`). **Cost:** 2,291,039 model
tokens, 13.69 USD at API prices (Opus castle games: about 5.50 USD). The plan meters moved from 42% to 45% (weekly,
all models), 22% to 28% (weekly Fable) and 14% to 32% (5-hour window); another Claude Code session on Fable ran at
the same time, so these are upper bounds for the game.

## Sol and Neon, seeds 3 and 4 (2026-11-26/27)
Four more games on the owner's "1 sol and 1 neon in parallel, then next 2" (seed 3 pair, then seed 4 pair; Sol
through the 600 s Codex launcher). Every audit passes, every call was answered.

| Run | Day 100 | 10k | 100k | 1M | Programs only, day 400 | Failed firings | Policies per agent |
|---|---|---|---|---|---|---|---|
| sol-castle-03 | 268,945 | 36 | 73 | (218) | 2,118,292 | 0.1% | 14 |
| neon-castle-03 | 267,059 | 38 | 81 | (173) | 3,273,365 | 2.6% | 21 |
| sol-castle-04 | 531,107 | 32 | 66 | (122) | 9,373,858 | 0.2% | 16 |
| neon-castle-04 | 213,895 | 37 | 84 | (198) | 2,640,256 | 2.6% | 17 |

With four seeds each: Sol reaches 100k on day 66 to 75 (median 71) and scores 269k to 531k; Neon reaches it on day
81 to 87 (median 85.5) and scores 158k to 267k. Every game built all five civic monuments and repeatable copies. The
day-100 score varies by a factor of two within a model; the milestone day varies by under 10 days, and the two
models' 100k ranges do not overlap.

## Group size check (bots)
The StewardCastle bot (one fixed strategy) on the castle preset, seed 1, 100 days: 5 agents 53,725 (10,745 per
agent), 10 agents 107,950 (10,795), 20 agents 216,351 (10,817). The rules scale linearly with the number of agents, so
a change in score per agent with N in model games measures coordination, not the rules. The largest wake stayed at
about 61k to 64k characters at every size (a fixed byte budget), so each agent sees a smaller share of a larger city.
