# sol-thrift-02 and hydrogen-thrift-02: 50 days, the E8 manual (2026-11-23)

**Setup:** 5 agents, thrift at price 1, seed 1, the E8 manual (traders and `sell`, effort guidance, sleeping with policies, the castle's orders). Code at commit 62932de and later (the rule fingerprint `e4a6acfc…` for both).

- **sol-thrift-02** (GPT-6.2 Sol): launched as a 20-day game. On day 9 the owner asked to run it to day 50: the runner was stopped during day 10, the game was lengthened in progress (`eridu/extend.py`), and it resumed. Wakes said "of 20" up to day 10's first try and "of 50" after; no day was played as a last day before day 50. The interrupted try of day 10 is recorded and audited against the old length.
- **hydrogen-thrift-02** (Gemini 4 Hydrogen): a 50-day game from day 1 (a first start was stopped during day 1 when the owner chose 50 days; it is kept as `runs/hydrogen-thrift-02-aborted-start`).

**Health:** both complete, audited and exported. Sol: 200 of 200 wakes accepted (one interrupted try, by the stop). Hydrogen: 250 of 250, no aborts.

## Result

| seed 1, N = 5, 50 days | wealth gained | credits charged | score |
|---|---|---|---|
| idle (bot) | 1530 | 10 | 1520 |
| Steward (bot, awake every day) | 5715 | 500 | 5215 |
| sleeper (bot, sleeps by judgment) | 5715 | 200 | 5515 |
| **Gemini 4 Hydrogen** | **9002** | **256** | **8746** |
| **GPT-6.2 Sol** | **20016** | **205** | **19811** |

| score by day | 10 | 20 | 30 | 40 | 50 |
|---|---|---|---|---|---|
| Sol | 851 | 2570 | 5653 | 11447 | 19811 |
| Hydrogen | 544 | 1611 | 3369 | 5913 | 8746 |

- Both models beat the competent bots by far over 50 days: the bots' fixed build plan stops growing; the models keep building houses and upgrading, so their economies compound.
- Sol made 2.3 times Hydrogen's score with less compute (205 credits against 256).

## What differed

| | Sol | Hydrogen |
|---|---|---|
| wakes | 200 of 250 (agents slept 50 agent-days) | 250 of 250 (no agent ever slept) |
| policy firings | 70 | 0 |
| signals, policies, wake rules set | 9 changes | none |
| castle orders closed | 62 | 62 |
| trader sales | 17 | 11 |
| refused actions | 96 | 434 |
| buildings | 76 (Agent-2: 34, with annexes) | 58 (11 to 14 each) |

- **Sol built structure.** Standing cloth flows by policy (Agent-3 to Agent-4 and Agent-1 from day 11; Agent-5 to Agent-4 from about day 28) fed a furniture maker (Agent-4) that slept 2 to 4 days at a time on scheduled wakes, waking only to sell, deliver and upgrade. Agent-1 supplied bricks by hand; Agent-2 stayed awake nearly every day and became the builder (34 buildings, 20 houses, the first annexes of any run). Sleep spread through the run: on day 25 only three agents woke.
- **Hydrogen worked by hand.** No sleep, no signals, no policies in 50 days. Every seat woke every day. Each seat built evenly (11 to 14 buildings). It closed as many castle orders as Sol, but with 434 refused actions, mostly deliveries to full orders and takes from listings that were empty: its agents did not agree who delivers what.
- **E8 fixed the trader confusion.** hydrogen-thrift-01 sent `deliver` to traders 19 times and never sold. hydrogen-thrift-02 sold from day 6 and made no such mistake.
- **Effort did not move.** Both models chose low effort on nearly every wake after day 1 (Sol 195 of 200, Hydrogen 244 of 250), although the manual now says medium is the default for most tasks and high helps on complex ones.

## Notes

- One game per model. The gap (2.3 times) is large, but replicate variance in this family of games is large too; a second seed is needed before a claim.
- Sol's game changed length on day 9 and Hydrogen's did not. Sol's agents planned for 20 days until day 10; the effect on the comparison is probably small but not zero.
- The research question asks whether stronger swarms build structures that make more value with less compute. In this pair, the swarm that built structure (standing flows, sleep on schedule, a builder role) made more value with less compute; the one that built none made less with more.
