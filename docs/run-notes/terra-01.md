# terra-01: the first real-model run with automation on (2026-11-23)

**Setup.** GPT-6.1 Terra for all 6 agents (Agent-1 to Agent-6), starting effort low, 6 days, the `full` preset (signals and policies, policy messages, tags, flags, sleep with wake rules, compute with transfers and routing, trader waves), seed 1. Headless. The run data is in `runs/terra-01/` (not in git: the export holds the agents' prompts).

```
python tools/hidden_launch.py --log runs/terra-01.log -- python tools/run_game.py --out runs/terra-01 --model gpt-6.1-terra@low --seats 6 --days 6 --preset full --seed 1
```

**Health.** 36 calls, 36 accepted, no aborted tries, no failed seats. The audit at export passed: 502 delivery checks, no leaks. The model pin is "unverified" (Codex reports only the requested name). Isolation: the runner's own Codex home with no AGENTS.md; a fresh empty folder and every tool off per call.

**What the agents did.**
- **No automation at all.** No agent defined a signal, a policy or a flag, set a wake rule or went to sleep, on any day. No reply even used those keys: the replies used `messages` (36), `actions` (34), `post` (25), `settings` (24, for listings and priorities) and `effort` (8). The wake shows the automation section and the manual describes it, so the agents saw it and did not use it.
- **Compute:** every agent woke at medium effort on days 1 to 3 and at low by day 6. No agent saved its grant or sent credits.
- **Economy:** wealth rose from 918 (day 1) to 1,406 (day 6); score 524. Five commissions were completed. Agents built 14 buildings and made some gifts and takes by hand.
- **Talk:** about 6 messages and 5 posts a day, almost all broadcasts announcing plans ("I am prioritizing furniture production; please cover bread and cloth").
- **Coordination misses:** most of the 33 refused actions were deliveries to a commission that other agents had already filled (for example "o2 needs no more bread", 4 times by one agent).

**What this run can and cannot say.** One short run of one model. It shows the mechanics work end to end with a real model (wakes, replies, delivery proofs, compute, traders, export, viewer). It does not show why Terra did not automate. Candidate reasons, untested: 6 days is too short for rules or sleep to pay; compute has no effect on score, so saving it gains nothing the agent values; Terra at low effort defaults to the manual actions it understands. A longer run, or another model, is needed before any claim about automation.

**Viewer.** The run plays in the viewer at `?run=runs/terra-01/export`. It showed that the day story was written for automation only: on an all-manual run it said "a quiet day" on days with commissions and gifts. Fixed: the story now also tells completed commissions, gifts by hand, buildings and talk. `tools/live_export.py` exports a run while it plays (from a read-only snapshot, so the runner is never blocked): `?run=runs/<run>/live`.
