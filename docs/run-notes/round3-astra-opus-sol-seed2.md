# Round 3: Astra, Opus and a second Sol seed on guild halls (100 days)

**Setup:** three games on `e10-build` at `a8ea5cf` (the round 2 build plus an agy limit of 12,500 tokens). 5 agents, guild_halls, 100 days, medium effort, headless. Guild halls are unchanged: on 2026-11-25 the owner decided to keep them as they are, compounding included. The owner approved each game:

| Run | Model | Seed | Owner's yes (2026-11-25) |
|---|---|---|---|
| astra-guild-01 | gpt-6.2-astra@medium | 1 | "Yes, start it" |
| opus-guild-01 | claude-opus-5-5@medium | 1 | "Yes, run both" (after Astra) |
| sol-guild-02 | gpt-6.2-sol@medium | 2 | "Yes, run both" (after Opus) |

Every audit passes, no absence check found a leak, and no wake was lost. Archives: `archive/games/<run>.zip` (the export with prompts and replies, the run logs and the live-export logs). The 5-day Hydrogen check is in `archive/games/hydrogen-check-02.zip`.

## Hydrogen check

On agy 1.5.16 a minimal Hydrogen call carries 11,367 to 11,433 input tokens (Neon: 10,660 to 10,710). The owner said to raise the limit. `AGY_CONTEXT_LIMIT` is now 12,500: the first limit's headroom of about 1,000 tokens over the largest measured prompt. hydrogen-check-02 (machines, seed 1, 5 days) then passed: 20 of 20 replies accepted, the audit replays all 5 days, every prompt from day 2 had the Problems list, and no prompt had an operator file or name.

## Results

| Run | Day 10 | Day 20 | Day 50 | Day 100 |
|---|---|---|---|---|
| astra-guild-01 | 761 | 3,565 | 50,286 | **1,988,022** |
| neon-guild-01 (round 2) | 737 | 2,857 | 28,203 | 506,586 |
| sol-guild-02 (seed 2) | 848 | 3,413 | 37,078 | **420,116** |
| sol-guild-01 (round 2, seed 1) | 825 | 3,121 | 27,399 | 227,258 |
| opus-guild-01 | 547 | 1,336 | 4,907 | **10,199** |

The bots reach 11,650 at day 100.

| Run | Wakes | Policy firings | Failed | Buildings at day 100 | Castle level 1 by | First guild hall | Guild halls at day 80 / 100 |
|---|---|---|---|---|---|---|---|
| astra-guild-01 | 333 | 21,668 | 6.9% | 8,897 | day 31 | day 32 | 156 / 336 |
| sol-guild-02 | 127 | 3,693 | 6.1% | 954 | day 43 | day 44 | 9 / 11 |
| opus-guild-01 | 99 | 929 | 22.1% | 52 | day 28 | none | 0 / 0 |

Failed firings by reason (the grouping of `compare_runs.py`): Astra 800 cannot afford, 465 no actions left, 143 no matching building, 66 listing, 27 order already filled. Sol seed 2: 145 no actions left, 51 order already filled, 21 cannot afford. Opus: all 205 were orders already filled.

## What the games show

- **Astra drove the guild-hall loop further than any model.** Its halls went from 7 at day 40 to 27 at day 60, 156 at day 80 and 336 at day 100. At day 80, 786 staffed hall workers gave about 786 policy-only actions a day (Neon's peak was 134). Late in the game the agents woke once or twice a day while their programs fired 500 to 900 times a day. In the last days most failed firings were upgrades the agents could not afford: the economy reached its limit of materials, not of actions.
- **Prompts grew past the budget for Astra.** From day 74 some agents' own programs filled most of a 40 to 54 KB prompt. The trim left out only lines of the agent's own building list (at most a few groups per wake, each list says how many). Programs, the Problems list, the inbox and orders were complete.
- **Opus played a small, quiet economy.** It completed castle level 1 first (day 28), then stayed at 52 buildings from about day 29 to the end and built no guild hall. Its agents filled castle and trader orders, timed sales to traders and slept for up to 9 days at a time. It finished below the bots. All its failures were delivery races (several agents' programs delivering to the same order).
- **Sol used guild halls on seed 2.** On seed 1 it never delivered to the castle. On seed 2 it completed castle level 1 on day 43, had 11 halls by day 100 and scored 420,116 (seed 1: 227,258). So "Sol does not use guild halls" was a property of one game, not of the model. One game per setup cannot rank models: an exact repeat once moved a model by 24.5k, and here the seed moved Sol by 193k.

## Transport

- **astra-guild-01:** on days 1 to 6 Astra's service stalled. Calls took about 20 s or 270 to 600 s, and output size was the same either way. A one-word reply took 154 s while Sol took 4.6 s through the same Codex home, with no reconnect events, so the delay was on the service side. 4 calls in days 1 and 2 hit the 300 s cut and were retried. The game was stopped after day 2 and resumed with a 600 s cut, set by a launcher (no source change, so the journal resumed as the same game). On the owner's "Pause it" it paused after day 6. On the owner's "Check and resume", one-word Astra calls took 5 to 6.5 s and the game resumed (14:04). After that no call failed. Totals: 336 answered calls, 10 cut at the timeout (each retried), 7 calls open when the runner stopped (redone on resume). Days 3 and 7 committed on their second try (the two resumes).
- **opus-guild-01:** 99 calls, all answered (median 6 s, slowest 18 s). Each call carried 12,700 to 14,000 input tokens: the game prompt only. 1.43 million tokens in all. Weekly Claude use was 20% before it started and 26% after the three games, including other work.
- **sol-guild-02:** 127 calls, all answered (median 61 s, slowest 220 s).

## Viewer changes made during these games

- The wealth tile and the City counts format numbers as en-US (an Indian-English browser showed 19,88,757).
- The City key scrolls, explains the far-zoom blocks and the goods wedges, and credits "KayKit (CC0)".
- The Network force layout no longer flies apart for seats with hundreds of buildings or policies: each node's share of its springs is divided by its total spring load when that is above 1 (in astra-guild-01 positions reached 1e64 while the game played). With Astra's 10,000 building nodes the view is still slow (about 1 frame a second).
