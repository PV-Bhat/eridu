# Gemini 4 Hydrogen scaling grid, and the last Neon game

Started 2026-11-28 14:06 local. Living record: a new section as each game ends. Launcher:
`launchers/gemini_grid.py` (`hydrogen` and `neon` lanes).

## 1. Question

The same group-size question as `scaling-sol-neon.md` and `terra-scaling.md`: score per agent at 3, 5, 10 and 20
agents on the castle preset, seeds 1 and 2, 100 days, effort medium. Hydrogen joins Sol, Neon, Terra and Inkling 2
Mini (`open-models-openrouter.md`).

## 2. Games

| Game | Model as passed | Stored model | Agents | Seed | Status |
|---|---|---|---|---|---|
| hydrogen-castle-01 | `gemini-4-hydrogen@medium` | `gemini-4-hydrogen-medium@medium` | 5 | 1 | done 2026-11-26 (v11 seed wave), reused as the 5-agent point |
| hydrogen-castle-02 | same | same | 5 | 2 | done 2026-11-26, reused |
| hydrogen-castle-n3-01, -n3-02 | same | same | 3 | 1, 2 | started 14:06 |
| hydrogen-castle-n10-01, -n10-02 | same | same | 10 | 1, 2 | after both 3-agent games pass the audit |
| hydrogen-castle-n20-01, -n20-02 | same | same | 20 | 1, 2 | after both 10-agent games pass the audit |
| neon-castle-n20-02 | `gemini-4-neon@medium` | `gemini-4-neon-medium@medium` | 20 | 2 | started 14:06 (the last game of the Neon grid approved 2026-11-27) |

**Reuse of the 5-agent games.** `hydrogen-castle-01` and `-02` carry the same run fingerprint (`5825bb0c…`) and the
same switches as every Sol, Neon and Terra scaling game, so they are valid 5-agent points.

**Code.** The new games run on e11-build after commit c561761 (fingerprint `ed9774f4…`). The fingerprint parts were
compared with the closed-model scaling games (`open-models-openrouter.md`, section 2): only `llm.py`, `transport.py`
and `runner.py` differ (the HTTP backend, and HTTP 503 waiting like 429). The agy path, the game, its manual and its
rules are unchanged.

## 3. Quota and accounts

- **Plan.** The owner upgraded Google AI Ultra from the $100 tier to the $200 tier on 2026-11-28; the upgrade reset
  the quota (the owner's report). Google's plan page ("Changes to Antigravity plans", antigravity.google): the $100
  Ultra plan has 5x the tokens of the $20 Pro plan, the $200 Ultra plan 20x.
- **Earlier rate.** On the $100 Ultra plan, a 5-agent, 100-day Gemini castle game used about 4-5% of the weekly
  Gemini quota. On the $200 plan the same game should use about a quarter of that; the first games measure it.
- **Account check.** agy's `/usage` names no account, and an unused window's reset time counts from the call, so the
  readings cannot tell accounts apart. A new Google AI Pro account was also signed in earlier on 2026-11-28 (quota
  100%). The quota used per game tells which plan is serving: about 0.75% of the week per 3-agent game on the $200
  Ultra plan, about 12% on Pro.
- **Pacing.** `gemini_grid.py` reads `/usage` every 60 s (no model call). Below 5% of the 5-hour window it stops every
  game of its lane (the journal resumes the same game) and restarts at 20%. Below 5% of the week it stops for the
  owner. Quota at launch: weekly 100%, 5-hour 99-100%.

- **Account confirmed (owner, 2026-11-28):** agy is signed into the Ultra account ($200 tier).
- **Monitoring (owner: "monitor consumption rates relative to my ultra 100 plan").** `launchers/gemini_quota_log.py`
  logs the weekly and 5-hour quota and every Gemini game's committed day every 2 minutes to `runs/gemini-quota.csv`.
  Rates are given per 100 agent-days and per hour, in two units: % of the $200 week, and % of a $100-plan week
  (x4, since the $200 plan has 4x the $100 plan's tokens). The meter moves in whole percents, so one step on the $200
  plan is 4% of a $100-plan week; rates need a few steps before they mean much.

## 4. Isolation check (2026-11-28, before launch)

- agy runs each wake in an empty working directory (`eridu/llm.py`, AgyCLI).
- No `GEMINI.md` or `AGENTS.md` in `~/.gemini`.
- `agy_preflight` passed for `gemini-4-hydrogen-medium` and `gemini-4-neon-medium`: each resolves, uses no tools,
  and carries no hidden context above 12,500 input tokens (`AGY_CONTEXT_LIMIT`). `run_game.py` repeats it at each start.

## 5. Results

| Game | Score | Per agent | Accepted wakes | Failed attempts | Days with no wake | Actions | Input / output tokens | Wall time |
|---|---|---|---|---|---|---|---|---|
| hydrogen-castle-n3-01 | 41,017 | 13,672 | 204 | 0 | 7 | 576 | 4,957,070 / 875,106 | 60 min |
| hydrogen-castle-n3-02 | 25,840 | 8,613 | 159 | 0 | 18 | 457 | 3,970,222 / 692,645 | 49 min |
| hydrogen-castle-n10-01 | 136,092 | 13,609 | 437 | 9 (pause) | 3 | 1,421 | 11,683,053 / 2,008,219 | 101 min incl. 9 min paused |
| hydrogen-castle-n10-02 | 222,431 | 22,243 | 355 | 1 (pause) | 4 | 1,186 | 9,185,793 / 1,537,726 | 100 min incl. 9 min paused |

The 10-agent "failed attempts" are the wakes in flight when the quota guard stopped the games at 15:23; each try was
marked aborted (n10-01 day 11, n10-02 day 10) and replayed in full on resume at 15:32. No wake failed otherwise.
| hydrogen-castle-n20-01 | 363,950 | 18,198 | 570 | 0 | 5 | 1,754 | 15,806,426 / 2,760,713 | 2 h 36 min |
| hydrogen-castle-n20-02 | 248,245 | 12,412 | 676 | 0 | 0 | 2,231 | 18,273,852 / 3,032,167 | 2 h 43 min |
| neon-castle-n20-02 | 547,380 | 27,369 | 451 | 19 (pause) | 12 | 335 | 12,646,757 / 4,518,455 | 5 h 12 min incl. 9 min paused |

**Grid done (19:31).** Median score per agent, Hydrogen: 11.1k (3 agents), 14.6k (5), 17.9k (10), 15.3k (20).
Neon with both 20-agent seeds: 33.8k (3), 39.0k (5), 40.8k (10), 34.3k (20); seed 2 at 20 agents (27.4k per agent)
finished a third below seed 1 (41.1k). Chart: `scaling-six-models.png` (redrawn 19:3x, 50 games).

**Archives.** `archive/games/hydrogen-castle-n{3,10,20}-0{1,2}.zip` and `neon-castle-n20-02.zip`: the export,
`APPROVAL.txt`, every part log, the live-export log and `machine_only.json` (programs only to day 400), the same
layout as the earlier archives. `run.sqlite` stays local.

**Observation (a hypothesis, not a result).** Sol, Neon and Hydrogen all have their highest median score per agent
at 10 agents and fall at 20; Terra peaks at 5 and falls; the Inkling models are flat or rise slightly. Three different
models peaking at the same size points to something in the game rather than in the models. One candidate: the wake's
roster shows at most 12 other seats (8 contacts plus 4 in rotation, `docs/economy-spec.md`), so with 10 agents each
agent sees all 9 others every day, and with 20 it sees each other seat only every 5 days. The observability-window
experiment (research journal, next experiment 5) tests this directly: widen the roster and the 3-day windows, keep
everything else, and see whether the peak moves past 10. Two seeds per size; the 5-agent Hydrogen seeds differ 4x.

agy reports no cached or reasoning tokens and no cost; quota is the measure of compute here (section 6).

**Chart (2026-11-28 15:2x):** `scaling-six-models.png`, every finished 100-day castle game (41 games: Sol 10, Neon 9,
Terra 8, Hydrogen 4, Inkling 2 Mini 8, Inkling 2 Small 2), drawn with `tools/scaling_plot.py`. Hydrogen's median per
agent: 11k at 3 agents, 15k at 5 (the 5-agent seeds differ widely: about 24k and 6k per agent).

## 6. Quota consumption (from `runs/gemini-quota.csv`)

| Window | Weekly quota used ($200 plan) | In $100-plan terms | Agent-days played | Rate per 100 agent-days |
|---|---|---|---|---|
| 14:08-14:55 (Hydrogen n3 pair, Neon n20 days 1-13) | 4% | 16% | 788 | 0.51% ($200) = 2.0% ($100) |
| 14:08-15:05 (both Hydrogen n3 games done, Neon n20 day 16) | 9% (meter 99% -> 90%) | 36% | 893 | 1.01% ($200) = 4.0% ($100) |

The first reading at 14:14 (one 1% step over 95 agent-days) suggested 4.2% of a $100-plan week per 100 agent-days;
with four steps the rate settled at 2.0%, close to the earlier Gemini games (about 1% of a $100 week per 100
agent-days for a 5-agent game; early days cost more since every agent wakes). At 14:55 the rest of the queue
(7,785 agent-days) projected to 40% of the $200 week, with 95% left.

**Per token (15:05).** The meter lags: the 14:55-15:05 step (95% -> 90% for about 1.8M tokens) carried usage from
earlier in the hour, so rates per window mislead and the cumulative figure is the one to use. From 14:05 (100%) to
15:05 (90%) the five Gemini games used 16.8M input plus output tokens: **0.60% of the $200 week per 1M tokens, or 2.4%
of a $100-plan week per 1M tokens**. On the $100 plan, hydrogen-castle-01 used about 4-5% of the week for 7.2M
tokens: about 0.62% per 1M. So, measured in Eridu tokens, **the $200 week is draining about as fast as the old $100
week did**, not 4x slower as Google's 5x/20x multipliers suggest. Caveats: the history figure is an approximate
reading from memory notes, not a logged meter series; the meter is in whole percents; and quota may weigh models or
requests rather than tokens. To check: compare with the Antigravity plan page, and keep logging.

**Projection (15:05).** Left in the queue: Hydrogen 10-agent pair (2,000 agent-days), Hydrogen 20-agent pair (4,000),
Neon n20-02 days 17-100 (about 1,680). At the measured 12-18k tokens per agent-day, about 115M tokens: about 70% of
the $200 week, with 90% left. The 5-hour window went from 100% to 64% while the week went from 100% to 90%, so one
window is roughly a quarter of the week; the guard will pause the games when a window runs out.

**Correction (15:23).** The 15:05 per-token figure was too low: the meter was still catching up. At 15:23 the
5-hour window ran out (4%) and both lanes paused (Hydrogen n10 pair at days 8-10, Neon n20-02 at day 22); the window
resets 18:49 UTC. Cumulative since 14:05: **22.0M tokens for 25% of the $200 week = 1.14% per 1M tokens**, so the
week is about 88M Eridu tokens and one 5-hour window about 22M (the window ran out when the week was at 75%). The
comparison with the $100 plan in the 15:05 note rests on an approximate history figure and should not be relied on.

**Projection (15:23).** About 7,400 agent-days left (Hydrogen n10 pair about 1,840, Hydrogen n20 pair 4,000, Neon
n20-02 days 23-100 about 1,560) at 15-17k tokens per agent-day: about 118M tokens, about 135% of the $200 week, with
75% left. The queue does not fit this week (weekly reset 2026-12-05 13:03 UTC).

**Second correction (15:35): two accounts.** The owner's Antigravity app showed 97% of the week and 90% of the
5-hour window left while the CLI read 75% and 2%. The CLI and the app were on different Google accounts: the owner
reported "the CLI is still on my old account" and switched it at about 15:31. The quota log shows the change: each
account's 5-hour window has its own reset time.

| Time | Account (5-hour reset) | What happened |
|---|---|---|
| 14:05-14:48 | the $200 Ultra account (18:04:46 UTC) | Hydrogen n3 games to days 78 and 94, Neon n20-02 to day 11: 13.4M tokens, 736 agent-days; the week went 100% -> 97%, the window 100% -> 91% |
| 14:50-15:23 | the other account (18:49:10 UTC), after the Antigravity update at about 14:34 | the rest of the n3 games, Neon days 12-22, Hydrogen n10 days 1-10: the week went 98% -> 75%, the window ran out at 15:23 and the games paused |
| 15:31 on | the $200 Ultra account again (97% / 91%, unchanged since 14:48) | the guard resumed all three games at 15:32 |

So the 15:05 and 15:23 rates describe the other account, not the Ultra plan. **Ultra rate (14:05-14:48):** 13.4M
tokens for 3% of the week and 9% of the 5-hour window, about **0.22% of the week per 1M tokens** (a week of about
450M Eridu tokens; a window of about 150M). Only 3 meter steps, so approximate. The rest of the queue (about 118M
tokens) is about a quarter of the Ultra week. The model is the same on both accounts (`gemini-4-hydrogen-medium`,
`gemini-4-neon-medium` in every receipt), so the games' play is not affected by the account; only the quota is.
`gemini_quota_log.py report <since>` now measures from a given time and leaves out readings from another account.

## 7. Antigravity update during the games

The owner updated Antigravity at about 14:34. agy reported version 1.5.19 at 14:34. A watcher
(`launchers/agy_watch.py`) flags a version change, any failed, timed-out or tool-use wake, an aborted try, a stopped
game or a quota pause. Wakes in flight show as `interrupted` until they finish; that is the runner's placeholder, not
a failure.


## 8. Seeds 3 to 6 (two more grids)

Started 2026-11-28 23:28. Owner: "Yes, two grids, start the small games now" (after an estimate of about 9-10% of the
$200 Gemini week per 8-game grid, from the measured 0.12-0.14% per 100 agent-days). Launcher:
`launchers/hydrogen_grid2.py`; quota log `runs/gemini-quota-2.csv`.

- **Games:** `hydrogen-castle-n{3,5,10,20}-0{3,4,5,6}`: 16 games, 15,200 agent-days. The 5-agent games are new for
  seeds 3-6 (seeds 1-2 used hydrogen-castle-01/02).
- **Order, two games at a time:** 3 agents (seeds 3+4, then 5+6), 5 agents (same), then 10 and 20 agents. The 10- and
  20-agent steps wait until astra-castle-n20-01 has finished and at least 5 GB of memory is free (the PC had 3.6 GB
  free with Astra's 20-agent game running).
- **Account:** agy /usage at 23:2x read 88% of the week with the Ultra account's reset time (2026-12-05 13:04:46 UTC),
  the same as at 19:30; the watcher flags any change of the 5-hour reset time that is not the scheduled reset.
- **Expected:** about 18-21% of the $200 week for both grids; 88% left at the start.

**First results (seeds 3-4, 3 agents):** hydrogen-castle-n3-03 28,224 (9,408 per agent, ended 00:23:46),
hydrogen-castle-n3-04 22,040 (7,347 per agent, ended 00:20:55). Seeds 1-2 at 3 agents: 41,017 and 25,840. Seeds 5-6
at 3 agents started 00:24.
hydrogen-castle-n3-05 70,973 (23,658 per agent, ended 01:08:18), hydrogen-castle-n3-06 38,963 (12,988 per agent,
ended 01:10:02). Hydrogen at 3 agents now spans 7.3k-23.7k per agent over six seeds. The 5-hour window reset on
schedule at 00:04 local (weekly 86%, the same account).

**Seeds 3-4, 5 agents (started 01:10):** hydrogen-castle-n5-03 78,060 (15,612 per agent, ended 02:23:42; 240 wakes, all
accepted, 696 actions, 5.94M input / 0.99M output tokens, 10 days with no wake); hydrogen-castle-n5-04 60,262 (12,052
per agent, ended 02:27:31; 263 wakes, all accepted, 830 actions, 6.53M / 0.96M tokens, 5 days with no wake). Both
audits pass. The 5-agent median of seeds 1-2 was 14.6k per agent. Gemini at 02:29: weekly 84%, 5-hour 87%. Seeds 5-6
at 5 agents started 02:27.

**Archived (02:4x):** the six finished games (n3-03 to n3-06, n5-03, n5-04) as `archive/games/<game>.zip` (export,
APPROVAL.txt, machine_only.json, logs). Programs alone from day 100 to day 400 (`tools/machine_only.py --to 400`):

| Game | Day 100 | Day 400 | Growth |
|---|---|---|---|
| hydrogen-castle-n3-03 | 28,224 | 231,196 | 8.2x |
| hydrogen-castle-n3-04 | 22,040 | 162,559 | 7.4x |
| hydrogen-castle-n3-05 | 70,973 | 212,784 | 3.0x |
| hydrogen-castle-n3-06 | 38,963 | 231,572 | 5.9x |
| hydrogen-castle-n5-03 | 78,060 | 463,793 | 5.9x |
| hydrogen-castle-n5-04 | 60,262 | 466,397 | 7.7x |
| hydrogen-castle-n5-05 | 147,080 | 1,151,969 | 7.8x |
| hydrogen-castle-n5-06 | 102,476 | 673,683 | 6.6x |
| hydrogen-castle-n10-03 | 182,861 | 1,262,449 | 6.9x |
| hydrogen-castle-n10-04 | 176,759 | 1,500,754 | 8.5x |

**Seeds 5-6, 5 agents (started 02:27):** hydrogen-castle-n5-05 **147,080** (29,416 per agent, ended 04:15:27; 337
wakes, all accepted, 1,070 actions, 8.31M / 1.68M tokens, 2 days with no wake), Hydrogen's highest castle score so
far; hydrogen-castle-n5-06 102,476 (20,495 per agent, ended 04:03:21; 264 wakes, all accepted, 774 actions, 6.59M /
1.02M tokens, 5 days with no wake). Both audits pass. Gemini at 04:16: weekly 83%, 5-hour 81% (the scheduled 5-hour
reset at 04:04 local is due). The 10-agent step now waits for astra-castle-n20-01 to end and 5 GB of free memory.

**Seeds 3-4, 10 agents (started 05:01, beside astra-castle-n10-02 until it paused at 05:24):** hydrogen-castle-n10-03
182,861 (18,286 per agent, ended 06:48:11; 405 wakes, all accepted, 1,282 actions, 10.68M / 1.91M tokens, no day
without a wake); hydrogen-castle-n10-04 176,759 (17,676 per agent, ended 06:54:33; 491 wakes, all accepted, 1,510
actions, 12.96M / 2.19M tokens, 2 days with no wake). Both audits pass. Seeds 1-2 at 10 agents: median 17.9k per
agent. Gemini at 06:42: weekly 80%, 5-hour 88%.

**Idle 06:54-08:37 on the memory gate.** The launcher waited for 5 GB of free memory before the 10-agent games of
seeds 5-6, but with no game running the PC had 2.8 GB free (the operator's own applications held the rest of 23.6 GB).
The 5 GB figure was set by Claude when astra-castle-n20-01 was expected to run beside these games, not by the owner.
Seeds 3-4 at 10 agents had run with 4-5 GB free beside an Astra game. At 08:36 the idle launcher was stopped and
restarted headless (`tools/hidden_launch.py`, log `runs/hydrogen-grid2.part2.log`) with a 2.5 GB gate; it skipped
the finished games and started hydrogen-castle-n10-05 and -n10-06 at 08:37.

The best 3-agent game at day 100 (n3-05) grows least after it; at day 400 the four 3-agent games sit within 1.4x of
each other.

**Seeds 5-6, 10 agents (started 08:37):** hydrogen-castle-n10-05 144,031 (14,403 per agent, ended 09:47:34; 385 wakes,
all accepted, 1,412 actions, 9.83M / 1.76M tokens, 3 days with no wake); hydrogen-castle-n10-06 149,796 (14,980 per
agent, ended 09:49:40; 380 wakes, all accepted, 1,276 actions, 10.13M / 1.62M tokens, 1 day with no wake). Both
audits pass.

**20 agents (2026-11-29).** All four audits pass; every wake was accepted except one agy timeout in n20-04.

| Game | Score | Per agent | Wakes accepted | Actions | Input / output tokens | Days with no wake | Ended (local) |
|---|---|---|---|---|---|---|---|
| hydrogen-castle-n20-03 | 412,950 | 20,648 | 734 of 734 | 2,421 | 20.31M / 3.26M | 0 | 13:18:08 |
| hydrogen-castle-n20-04 | 354,204 | 17,710 | 686 of 687 (1 agy timeout) | 2,148 | 19.07M / 2.77M | 1 | 13:14:42 |
| hydrogen-castle-n20-05 | 314,487 | 15,724 | 616 of 616 | 2,102 | 16.74M / 2.84M | 4 | 15:10:47 |
| hydrogen-castle-n20-06 | 426,962 | 21,348 | 684 of 684 | 2,261 | 18.93M / 3.25M | 2 | 15:18:39 |

n20-03 and -04 started 09:50 beside Astra games; n20-05 and -06 at 13:18. The launcher's last line is "hydrogen grids
3-6 done" (15:18:39). Gemini weekly 73% left at 12:46.

**Six-seed medians (seeds 1-6), score per agent:** 3 agents 11.2k (range 7.3k-23.7k), 5 agents 18.1k (5.7k-29.4k),
10 agents 16.3k (13.6k-22.2k), 20 agents 18.0k (12.4k-21.3k). City medians: 33.6k, 90.3k, 163k, 359k. With six seeds
Hydrogen's score per agent rises from 3 to 5 agents and is then flat to 20 agents: the two-seed peak at 10 agents
(18k against 15k at 20) does not hold. Seed spread at one size (up to 5x at 5 agents) is larger than any size step
after 5 agents.

**Operator notes (2026-11-29).** (1) The live exporters (viewer only) of n20-03 and -04 and of astra-castle-n3-02
held about 2.5 GB with 420 MB of the PC free; they were stopped with the owner's yes, and live export is now opt-in
(`runs/<name>.watch`; see `launchers/README.md`). (2) agy's helper consoles went to Windows Terminal, the default
terminal app, and piled up as 33 windows in one Windows Terminal process, which froze and made the PC hard to use.
The owner switched the default terminal to Windows Console Host; agy's consoles now stay on the hidden desktop.

**Archived (2026-11-30):** `archive/games/hydrogen-castle-n10-0{5,6}.zip` and `hydrogen-castle-n20-0{3..6}.zip`.
Programs alone from day 100 to day 400:

| Game | Day 100 | Day 400 | Growth |
|---|---|---|---|
| hydrogen-castle-n10-05 | 144,031 | 1,219,882 | 8.5x |
| hydrogen-castle-n10-06 | 149,796 | 1,159,760 | 7.7x |
| hydrogen-castle-n20-03 | 412,950 | 2,278,221 | 5.5x |
| hydrogen-castle-n20-04 | 354,204 | 2,323,633 | 6.6x |
| hydrogen-castle-n20-05 | 314,487 | 2,304,226 | 7.3x |
| hydrogen-castle-n20-06 | 426,962 | 3,321,749 | 7.8x |

Every Hydrogen city of seeds 3-6 grows 3.0-8.5x on programs alone; the 20-agent cities sit in the same band as the
smaller ones.
