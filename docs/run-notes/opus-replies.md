# Why Claude Opus 5.5 scores low: a reading of its replies

2026-11-28. Owner: "I am still surprised opus performed so badly ... read through the opus replies first". Source:
every wake of `opus-castle-01` and `opus-castle-02` (castle preset, 5 agents, 100 days, `claude-opus-5-5@medium`,
seeds 1 and 2): prompt, reply and receipt in `export/private/attempts/`. No model calls were made for this reading.

## Scores

Opus 9,502 and 6,352; Sol 280,253 and 333,043; Astra 989,621 (seed 1); the StewardCastle bot 53,725 on seed 1. Opus is
last on both seeds and also last on guild halls (`opus-guild-01`: 10,199, below the bots' 11,650).

## What the replies show

| Game | Score | Wakes | Replies that sleep | Effort chosen by the agents | Output tokens per wake (median) | Builds | Upgrades | Deliveries |
|---|---|---|---|---|---|---|---|---|
| opus-castle-01 | 9,502 | 121 | 104 | low 78, medium 43 | 299 | 32 | **6** | 122 |
| opus-castle-02 | 6,352 | 127 | 111 | low 71, medium 56 | 446 | 29 | **0** | 110 |
| sol-castle-01 | 280,253 | 163 | 132 | medium 154, low 8, high 1 | 3,068 | 94 | **109** | 186 |
| sol-castle-02 | 333,043 | 151 | 123 | medium 146, low 4, high 1 | 3,278 | 96 | **130** | 152 |
| astra-castle-01 | 989,621 | 333 | 62 | medium 291, high 40, low 2 | 707 | 208 | **291** | 272 |
| neon-castle-01 | 158,130 | 129 | 28 | medium 127, low 2 | 13,748 | 21 | 16 | 40 |

1. **Opus hardly invests.** 6 and 0 upgrades in 100 days, against 109-130 for Sol and 291 for Astra. Upgrades are
   how a city compounds. Opus wrote policies (49 program updates in game 1), but they stage, sell and deliver; they
   seldom build or upgrade.
2. **Opus picks low effort for itself.** On about 60% of its wakes the agents set their own effort to low, and a
   median wake writes 300-450 output tokens. Sol and Astra stay at medium or high on almost every wake. Sleeping is
   not the difference: Sol sleeps on a similar share of replies.
3. **The goal Opus works on is the castle and the orders.** Its notes track "castle L1 needs N bread" for weeks and
   push surplus goods into orders and the castle. Both games stalled on bread for about 30 days before castle level 1
   (seed 1: days 18-51; seed 2: days 25-59).
4. **Bottlenecks are handled by asking, not by building.** Agents ask each other by message for bricks, timber or
   grain ("Asked all for timber", repeated over days 42-51 in seed 2) instead of building the woodlot, farm or bakery
   that would end the shortage, or buying from a trader. Counterparts are often asleep for 4-6 days, so requests wait:
   in seed 1, Agent-5 asked for 6 bricks on day 15, paid 25 coin on day 21 and had not received them on day 24.
5. **Surpluses sit idle.** Seed 1: Agent-2 held 87, then 127, then 167 spare bricks and 190 coin from day 70 ("idle,
   127 bricks spare, 190 coin. Policies auto. Sleep.") while others had asked for bricks to upgrade. Seed 2: coin
   piled up unused (368, 457, 614, 681). The settlement held 100-150 spare cloth in both games.

## Interpretation (hypotheses, not results)

Opus plays a careful, low-compute, cooperative game: roles agreed by message on day 1, orders filled, the castle fed,
compute saved with low effort and long sleeps. What it lacks is the step the strong games share: turning income into
new production every few days. Candidate causes, in order of how cheaply they can be tested:

1. **Effort.** The agents choose low effort themselves, and Claude's `--effort` levels may give far less thinking than
   the GPT and Gemini levels of the same name. Thin wakes favour local moves (deliver, sell) over plans that pay later.
   Test: an Opus castle game at a higher base effort (`claude-opus-5-5@high`), same seed.
2. **Weight on compute.** The wake's first line ranks settlement value first and swarm compute surplus second. Opus
   may weigh the second far more than other models do (low effort, long sleeps). Test: read the manual's compute
   section against Opus's effort choices; compare a game with the compute switch's surplus line removed (a rules
   change, so a separate arm, not the benchmark).
3. **Prompt path.** Claude gets the manual as a system prompt file (`--system-prompt-file`) and the wake on stdin;
   Codex and agy get one combined text with a no-tools preamble. Same content, different framing. Test: hard to
   isolate without changing the backend; lowest priority.

Two seeds per preset; the pattern (no upgrades, low effort, bottleneck by asking) is the same on both seeds and on
guild halls, so it looks like the model's play, not seed noise.
