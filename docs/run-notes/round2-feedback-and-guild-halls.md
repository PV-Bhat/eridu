# Round 2: feedback for agents, and guild halls (Sol and Neon, 100 days)

**Setup:** four games on `e10-build` at `6d7b1a2` (the City redesign plus the merge of `e10-next`: the Problems list, failure counts by reason, error wakes, type checks at save, every signal name shown, a 300 s Codex timeout). 5 agents, seed 1, 100 days, medium effort, headless. The owner approved the list on 2026-11-24 ("Yes, stages 0-2").

| Run | Model | Preset |
|---|---|---|
| sol-machines-03 | gpt-6.2-sol@medium | machines |
| neon-machines-02 | gemini-4-neon@medium | machines |
| sol-guild-01 | gpt-6.2-sol@medium | guild_halls |
| neon-guild-01 | gemini-4-neon@medium | guild_halls |

Stage 1 (the two machines games) ran in parallel. Each stage 2 game started when the game of the same model in stage 1 finished. Every audit passes, every day committed on its first try, and no absence check found a leak. Archives: `archive/games/<run>.zip` (the full export with prompts and replies, the run log and the live-export log).

## Checks before the games (stage 0)

- Bot baselines on the merged build: 2,050 at day 20 and 11,650 at day 100 on both presets, the same as before the merge.
- A delivery check with mock backends, through the runner and the transport: an error wake (a signal that divides by zero on day 3 woke its sleeping owner on day 4, and the wake named the signal), the Problems list ("g1 (p1): refused 3 times (d2-d4)"), a failure count read by a signal, and a type error refused at save all reached the receiving agent's prompt. The journal stored the same prompt that each backend received.
- The test suite: 669 passed. Viewer: 103 passed, typecheck clean.
- Hydrogen 5-day check: not run. The agy pre-flight refused it, because a minimal Hydrogen call carried 11,379 input tokens, more than the limit of 11,000 (`AGY_CONTEXT_LIMIT`). agy updated itself to 1.5.16 on 2026-11-24. Asked about its hidden instructions, Hydrogen listed only agy's own sections, its built-in skills (written into the throwaway home) and temporary paths: no CLAUDE.md, memory, email or project. Neon passes at 10,660 to 10,710 tokens. The limit is unchanged; it is the owner's decision. The first real wakes of neon-machines-02 replaced this check: on day 2 each prompt had the Problems list and the full signal list.

## Results

| Run | Day 10 | Day 20 | Day 50 | Day 100 | Compute surplus |
|---|---|---|---|---|---|
| sol-machines-02 (round 1) | 808 | 2,987 | 30,708 | 222,801 | 785 |
| sol-machines-03 | 653 | 2,392 | 27,697 | **231,825** | 766 |
| sol-guild-01 | 825 | 3,121 | 27,399 | **227,258** | 733 |
| neon-machines-01 (round 1) | 776 | 3,100 | 31,475 | 238,817 | 890 |
| neon-machines-02 | 758 | 2,928 | 30,858 | **220,810** | 872 |
| neon-guild-01 | 737 | 2,857 | 28,203 | **506,586** | 822 |

The bots reach 11,650 at day 100 on both presets.

| Run | Wakes | Policy firings | Failed | Buildings at day 100 | Cross-agent reads |
|---|---|---|---|---|---|
| sol-machines-02 | 120 | 2,910 | 14.3% | 365 | 40 |
| sol-machines-03 | 120 | 2,804 | 10.6% | 389 | 25 |
| sol-guild-01 | 160 | 2,829 | 7.1% | 449 | 0 |
| neon-machines-01 | 83 | 3,872 | 28.3% | 364 | 794 |
| neon-machines-02 | 91 | 2,778 | 5.7% | 388 | 506 |
| neon-guild-01 | 103 | 5,809 | 2.4% | 1,558 | 360 |

Failed firings by reason (the counts from this note's own grouping of the refusal texts):

| Run | No actions left | Order already filled | Broken signal | Other reasons |
|---|---|---|---|---|
| sol-machines-02 | 204 | 79 | 81 | 52 |
| sol-machines-03 | 233 | 40 | 0 | 24 |
| neon-machines-01 | 620 | 424 | 0 | 53 |
| neon-machines-02 | 72 | 65 | 0 | 22 |

## What changed with feedback (stage 1 against round 1)

- **Failed firings fell.** Neon from 28.3% to 5.7%: far fewer "no actions left" (620 to 72) and fewer lost delivery races (424 to 65). Sol from 14.3% to 10.6%.
- **No broken signals.** In sol-machines-02 one computed signal failed every day from day 20 to day 25 (81 failed firings). In round 2 the type check refused such signals at save (24 Sol edits refused at save, each with its reason in the next wake), and no signal broke at runtime, so no error wake fired in any of the four games.
- **Agents used the failure counts.** At day 100, Sol's programs had 8 policies that read `["refused", policy, 1]` (fallbacks when a construction policy was refused the day before), and Neon's had 4 signals on `["refused_all", 1]`. Round 1 had no such expressions.
- **Scores did not move in one direction:** Sol +9,024, Neon -18,007. One game per setup cannot separate this from chance: an exact repeat of one game once moved a model by 24.5k. Both games built more (388 and 389 buildings, against 364 and 365).

## Guild halls (stage 2)

- **Neon used them; Sol did not.** neon-guild-01 completed castle level 1 on day 22 and had 4 guild halls by day 33. sol-guild-01 never delivered to the castle and built no guild hall; its game stayed close to the machines games (227,258).
- **The guild halls compound.** A staffed guild hall gives one policy-only action a day for each worker on its staff (`engine.open_day`), and the rules set no limit on how many halls an agent builds. Neon built more halls as it grew:

| Day | Buildings | Guild halls | Hall actions a day |
|---|---|---|---|
| 25 | 58 | 3 | 5 |
| 40 | 87 | 5 | 10 |
| 60 | 225 | 8 | 42 |
| 80 | 739 | 23 | 134 |
| 100 | 1,558 | 27 | 30 |

  The 5 agents have 25 shared and policy-only actions a day without halls; at day 80 the halls added 134. More actions built more houses, more houses gave more workers, and more workers staffed more halls. Neon's programs fired 995 times from day 75 to day 82 with one wake and no failures. On day 100 most halls were unstaffed (30 hall actions). The score went from 125,000 at day 80 to 506,586 at day 100.
- **This is the rules working as written, not an engine fault:** the audit replays every day and passes. Whether guild halls should compound without a limit is a balance question for the owner. The owner decided on 2026-11-25 to keep guild halls as they are, compounding included ("keep the automation compounding").

## Transport

- No failed calls in sol-machines-03, neon-machines-02 or neon-guild-01.
- sol-guild-01: 3 Codex calls hung (days 53, 80 and 93) and were cut at 300 s. Each retry answered in 14 to 133 s, so no wake was lost.
- Wall time: 4,951 s, 5,050 s, 6,529 s and 6,753 s (stage 1 in parallel, stage 2 in parallel).
