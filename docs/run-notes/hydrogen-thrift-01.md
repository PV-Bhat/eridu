# hydrogen-thrift-01: Gemini 4 Hydrogen, 5 agents, 20 days, thrift at price 1 (2026-11-23)

**Setup:** the same as [sol-thrift-01](sol-thrift-01.md), with `--model gemini-4-hydrogen@medium` and `--out runs/hydrogen-thrift-01`. Code: commit d5f0f1d (the same rule fingerprint as the Sol run). agy 1.5.15. Before the run, live calls checked the isolation: a canary file read, a listing of the operator's `.claude` folder and shell commands were all denied, and no canary or private text reached a reply. When the model asks for two shell commands in one turn, agy marks the second one "DONE" after it denies the first. A side-effect test showed that the second command does not run.

**Health:** 20 of 20 days committed, 97 of 97 wakes accepted, 0 aborted tries, 0 stops. The audit passed in the final export.

## Result

| swarm (seed 1, N = 5, 20 days) | wealth gained | credits charged | score at price 1 |
|---|---|---|---|
| idle (bot) | 630 | 10 | 620 |
| napper (bot, blind sleep) | 1935 | 100 | 1835 |
| **Gemini 4 Hydrogen** | **1989** | **103** | **1886** |
| Steward (bot, awake every day) | 2115 | 200 | 1915 |
| sleeper (bot, sleeps by judgment) | 2115 | 100 | 2015 |
| GPT-6.2 Sol | 2513 | 95 | 2418 |

- Hydrogen made 6% less wealth than the competent solo bot, and 21% less than Sol.
- It spent about the same compute as Sol, by the same lever: low effort after day 1 (92 of 97 wakes).
- Its score sits between the blind-sleep bot and the competent bot: the price kept it above the Steward's compute cost, but not above the Steward's score.

## What the agents did

- **Slow start, late growth.** The score was 328 on day 8 (Sol: 622) and 1029 on day 16 (Sol: 1673). The last day added 310 (houses do not eat on the last day).
- **Talk on the board, not to each other.** 92 board posts and only 8 direct messages, 7 of them by day 2 (Sol: 80 posts and 109 messages).
- **Many wasted actions.** 56 refusals (Sol: 73, but with fewer applied actions here: 123):
  - 19 deliveries to trader visits (`t1`, `t2`, `t4`) as if they were commissions. A sale to a trader is a separate `sell` action. Sol used it correctly. **Hydrogen made no trader sale in 20 days.**
  - 32 deliveries to commissions that were already full: several seats delivered to the same commission on the same day.
- **9 commissions closed** (Sol: 18).
- **No automation.** No policy, signal, flag or wake rule all game. Two seats slept only at the end (Agent-4 from day 18, Agent-2 from day 19, both until day 20).
- **Coin at the end:** 103 to 188 per seat, more even than Sol's 176 to 538.

## Notes

- One run per model. Treat the ranking Sol > bots > Hydrogen as a first look, not a result.
- The trader confusion is a model finding, but the manual could separate the two more clearly (an order is `o…`, `deliver`; a trader is `t…`, `sell`). A change to the manual changes the rule fingerprint, so it belongs before the next comparison set, not between these two runs.
- Neither model built automation structures under thrift at price 1. Both cut compute by effort. This is the main open point for the research question.
