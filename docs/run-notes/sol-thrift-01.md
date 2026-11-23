# sol-thrift-01: GPT-6.2 Sol, 5 agents, 20 days, thrift at price 1 (2026-11-23)

**Setup:** `python tools/run_game.py --out runs/sol-thrift-01 --model gpt-6.2-sol@medium --seats 5 --days 20 --preset thrift --seed 1 --owner-approved "owner, 2026-11-23, in chat"`, launched headless with `tools/hidden_launch.py`. Isolation preflight: Codex seats used the isolated home (no AGENTS.md). Code: commit 1ade27d (rule fingerprint `e4e72f83…`).

**Health:** 20 of 20 days committed, 90 of 90 wakes accepted, 0 aborted tries, 0 stops. The audit passed in the final export. It played for 446 s.

## Result

| swarm (seed 1, N = 5, 20 days) | wealth gained | credits charged | score at price 1 | score per agent |
|---|---|---|---|---|
| idle (free check-ins only) | 630 | 10 | 620 | 124.0 |
| napper (blind sleep) | 1935 | 100 | 1835 | 367.0 |
| Steward (competent solo bot, awake every day) | 2115 | 200 | 1915 | 383.0 |
| sleeper (Steward, sleeps when it has nothing to do) | 2115 | 100 | 2015 | 403.0 |
| **GPT-6.2 Sol** | **2513** | **95** | **2418** | **483.6** |

The bot rows are `tools/calibrate_price.py` swarms played on this run's seed and N (the bots ignore the price).

- **Value:** Sol made 19% more wealth than the competent bot, on the same seed.
- **Compute:** Sol used fewer than half of the Steward's credits (95 against 200), and fewer than the sleeper's.
- **Score:** Sol scored 20% above the best reference swarm (the sleeper).

## What the agents did

- **They saved compute by effort, not by sleep.** Every seat woke at medium effort on day 1 and then chose low effort for every later wake (85 of 90 wakes). Four seats stayed awake every day.
- **One seat slept by judgment.** Agent-3 took short scheduled naps from day 5 (asleep 10 of 20 days, scheduled wakes only), so it was charged for 10 wakes.
- **There was almost no automation.** One policy in the game: from day 11, Agent-2 gave 1 cloth to Agent-5 each day when it had cloth (it fired 7 times, and 2 of those were refused for no stock). Agent-2 also set one signal and raised two flags on day 3. No seat changed its wake rule or used compute policies, and no seat transferred compute.
- **Coordination was by talk.** 109 direct messages and 80 board posts. 18 commissions closed (pooled deliveries, for example bricks sent to another seat's upgrades). 7 trader sales. 73 actions were refused.
- **Wealth was uneven:** coin at the end ranged from 176 (Agent-5, the receiver of the cloth policy) to 538 (Agent-2).

## Notes

- One run. Replicate variance in the predecessor game was about 20k on a similar scale (memory: replicate variance), so this ranks Sol against the bots only loosely. The margin over the bots (about 400 points) is large compared with the bot spread across seeds, but a second seed is needed before any claim.
- This run tests the price's intent: value stayed first (wealth +19%), and the agents responded to the price (low effort), but they did not build automation structures. The research question asks whether swarms build structures that make more value with less compute. Here they found the cheapest lever (effort) and kept coordinating by talk.
- **The game can be continued.** `python tools/run_game.py --out runs/sol-thrift-01 --days 30 --extend …` (same model, seats, seed and preset) adds days after day 20 (`eridu/extend.py`). Day 20 stays the last day of the first part (orders expired, houses did not eat, and wakes said it was the last day). The continuation needs the owner's yes and code with the same fingerprint (any change to the engine sources prevents it; run it from this commit).
