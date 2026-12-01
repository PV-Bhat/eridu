# GPT-6.2 Astra scaling grid

Started 2026-11-28 20:53 local. Living record: a new section as each game ends. Launcher: `launchers/astra_grid.py`
(with `launchers/run_with_codex_timeout_e11.py` for the 600 s Codex timeout).

## 1. Question

The same group-size question as the other grids (`scaling-sol-neon.md`, `terra-scaling.md`, `hydrogen-scaling.md`,
`open-models-openrouter.md`): score per agent at 3, 5, 10 and 20 agents, castle preset, 100 days, effort medium.
Sol, Neon and Hydrogen all peak at 10 agents. Astra is the strongest model so far (990k and 350k at 5 agents, and its
programs keep compounding 10-30x after day 100). The owner: "I suspect astra's behavior will be the most
interesting." Does a stronger model move the peak past 10, or does the game cap every model there?

## 2. Games and order

| Game | Agents | Seed | Status |
|---|---|---|---|
| astra-castle-01 | 5 | 1 | done 2026-11-26 (v11 round 1), reused as the 5-agent point |
| astra-castle-02 | 5 | 2 | done 2026-11-26, reused |
| astra-castle-n10-01 | 10 | 1 | started 20:53 (the measuring game) |
| astra-castle-n3-01 | 3 | 1 | next (moved ahead of n20-01, 21:29) |
| astra-castle-n20-01 | 20 | 1 | then, until Codex runs out |
| astra-castle-n10-02, -n20-02, -n3-02 | 10, 20, 3 | 2 | after seed 1; started or resumed while Codex has 5% or more |

Model `gpt-6.2-astra@medium` (as stored in astra-castle-01/02, which carry the scaling games' fingerprint
`5825bb0c…`). The new games run on e11-build after c561761 (fingerprint `ed9774f4…`); only `llm.py`, `transport.py`
and `runner.py` differ from the scaling games (`open-models-openrouter.md`, section 2), not the game, manual or rules.

**Order (owner).** First "Yes, start Astra" for the queue n10-01, n10-02, n20-01, n20-02, then n3-01 and n3-02; then,
before any game started, "i suggest doing 1 seed grid first, because we are unsure how much usage we need, then seed 2
after". The queue is now seed 1 at 10, 20 and 3 agents, then seed 2 in the same order, one game at a time (Astra's
20-agent games are heavy and its Codex service has stalled before).

## 3. Compute

- **Codex.** The owner used a Codex reset credit on 2026-11-28. Codex then read 100% of the week, with the next reset
  2026-12-05 19:44 UTC: **a reset credit starts a fresh 7-day window** (the previous window would have reset
  2026-12-02 13:03 UTC).
- **Measurement.** `astra_grid.py` reads the Codex weekly quota every 120 s (app-server `account/rateLimits/read`, no
  model call) with every Astra game's day, into `runs/codex-quota.csv`. Before each game it projects the game's cost
  from the quota the finished Astra games used per agent-day (x1.25) and does not start a game that would not fit
  with 5% to spare. Below 3% of the week it stops the running game (the journal resumes the same game).
- **Estimate before the games.** About 14M tokens per 10-agent game and 24M per 20-agent game, scaled from Astra's
  5-agent games (about 9M) the way Sol's tokens grew with group size; at Sol's measured Codex rate (about 0.55% of
  the week per 1M tokens) the four 10- and 20-agent games come to about 40% of the week, more if Codex weighs Astra's
  tokens more heavily. The measuring game replaces this estimate.

- **First readings (21:01).** 5% of the week for days 1-11 of astra-castle-n10-01 (about 3.1M tokens, 110
  agent-days): about **1.6% of the week per 1M tokens, roughly 3x Sol's rate**. Astra also uses about 2.4x Sol's
  tokens per agent-day over a full game (astra-castle-01/02: 16.5-18.6k; Sol 6.5-7.8k), so an Astra agent-day costs
  about 7x a Sol agent-day in Codex quota. Early days cost more (Astra days 1-11: 24-27k tokens per agent-day).
  Projection then: n10 about 31% of the week, n20 about 55%, n3 about 9%; seed 1 about 95%. At 21:29 (day 52 of
  n10-01) the week was at 80%: the 10-agent game will take about 35-40%.
- **Owner's decision (21:2x):** "I would say to keep the run going and exhaust codex and pause when finished. I will
  use my next reset for my own use." `astra_grid.py` would have refused n20-01 on its projection, so it was stopped
  by hand (only the launcher; the game, pid 48212, and its live export kept running) and replaced by
  `launchers/astra_grid2.py` at 21:29. Version 2 adopts the running n10-01 by its process id, then runs n3-01 (moved
  ahead of n20-01 so that two seed-1 games finish for certain), then n20-01, then seed 2 (n10-02, n20-02, n3-02). It
  starts or resumes a game while Codex has at least 5% of the week, and below 2% it stops the running game (the
  journal resumes the same game) and exits. Resume after the weekly reset (2026-12-05 19:44 UTC) by starting
  `astra_grid2.py` again; the owner's second reset credit is not used for Eridu.

## 4. Checks before launch (2026-11-28)

- **Service.** One-word calls through Codex: Astra 4.8 s three times, Sol 4.9 s (`launchers/codex_tiny.py`). In
  astra-guild-01 (2026-11-25) Astra's service stalled for minutes per call; not today.
- **Isolation.** `run_game.py` pre-flight: Codex seats use the isolated home `~/.armor-exchange/codex-home` with no
  `AGENTS.md`. Day 1 wakes answered in 14-20 s each, model id `gpt-6.2-astra` in every receipt.
- **Memory.** 3.6 GB free of 23.6 GB at launch; no other games running.
- **Launch history.** The first launch attempt stopped at once on a syntax error in the launcher (a stray quote when
  the owner's words were added); nothing ran. Log kept as `runs/astra-grid.syntax-error.log`.

## 5. Results

| Game | Score | Per agent | Accepted wakes | Failed attempts | Days with no wake | Actions | Input / output tokens | Codex used | Wall time |
|---|---|---|---|---|---|---|---|---|---|
| astra-castle-01 (5 agents, earlier) | 989,621 | 197,924 | | | | | 9.3M total | not logged | |
| astra-castle-02 (5 agents, earlier) | 349,538 | 69,908 | | | | | 8.2M total | not logged | |
| astra-castle-n10-01 | 1,040,915 | 104,092 | 539 | 0 | 5 | 2,279 | 14,852,562 / 469,527 | 28% of the week | 87 min |
| astra-castle-n3-01 | 183,756 | 61,252 | 228 | 0 | 11 | 863 | 6,032,528 / 155,791 | about 10% | 36 min |
| astra-castle-n20-01 | 13,780,860 (export; audit pending) | 689,043 | 910 | 0 | 0 | 3,357 | 25,862,496 / 1,201,794 | 51% of the week | 4 h 0 min play, 1 h 27 min export |
| astra-castle-n10-02 | 2,559,026 | 255,903 | 424 | 6 (runner stopped at the quota pause) | 2 | 1,629 | 11,373,970 / 502,168 | about 23% (days 1-21 about 9%, days 21-100 14%) | 23 min + 2 h 11 min |
| astra-castle-n3-02 | 1,183,411 | 394,470 | 107 | 0 | 33 | 360 | 2,791,870 / 189,677 | about 7% | 1 h 59 min |

**n10-01 (ended 22:20:45).** The highest city score of any Eridu game so far, but on seed 1 doubling the swarm from
5 to 10 agents barely grew the city (989,621 -> 1,040,915), so the score per agent fell by about half. One seed only:
the two 5-agent seeds differ about 3x. Tokens by phase: days 1-40 about 25k per agent-day, days 41-80 about 9-10k,
days 81-100 under 5k (the agents mostly sleep while their programs run). Codex: 100% -> 72%, about 1.8% of the week
per 1M tokens. Wakes answered in a median 19 s, slowest 107 s; none near the 600 s limit.

**n3-01 (ended about 22:57) and a launcher stop.** Score 183,756 (61,252 per agent). The launcher process
(`astra_grid2.py`) stopped without a log line between 22:55 and 22:57: its quota log ends at 22:55, and Windows
recorded no application error or resource-exhaustion event. The game, a separate process, finished and exported on
its own; the audit passes (100 days, 183,756). At 23:16 the stop was found and the launcher restarted at 23:17; it
skipped the two finished games and started astra-castle-n20-01 at 23:18 with Codex at 62%. The watcher now also
checks that the launcher process is alive.

**n20-01: play ended 03:17, export slow (2026-11-29).** The game played 100 days in 14,388 s (4 h 0 min) and then
began its final export. Its journal is 1.72 GB. The live export (a viewer convenience, `tools/live_export.py`) took
longer each cycle as the journal grew: 20 s per cycle at the start, 34 min for the last cycle (02:24 -> 02:58). At
04:17 the final export was still running (game process 3.8 GB) beside the live export (2.6 GB), with 0.6 GB of memory
free. The live export was stopped by hand at 04:18 (it only feeds the viewer; the final export is the record); free
memory rose to 3.5 GB. Tooling note: the export cost grows faster than linearly with the journal, which matters for
20-agent games of strong models.

**n20-01 result.** The final export ended about 04:44 and reported 100 days, score **13,780,860** (689,043 per
agent), compute surplus 1,586: 13x the 10-agent game of the same seed and the highest Eridu score so far. All 910
wakes accepted, no failed attempts, every agent woke on every day that had wakes. Codex 61% -> 10% (about 1.9% of the
week per 1M tokens, the same rate as n10-01).

Where the score comes from: the agents' programs kept building. Buildings and score by day (observer snapshots):

| Day | 20 | 40 | 60 | 70 | 80 | 90 | 100 |
|---|---|---|---|---|---|---|---|
| Buildings | 197 | 403 | 1,925 | 5,056 | 14,113 | 39,563 | 72,435 |
| Score | 13,443 | 88,899 | 345,574 | 719,489 | 1,778,982 | 4,713,157 | 13,780,860 |

From day 60 the building count grows about 2.7x per 10 days. At day 100: 22,047 houses, 9,965 woodlots, 9,424
joineries, 7,962 kilns, 7,221 clay pits, 4,817 farms, 3,481 bakeries, 2,935 guild halls. astra-castle-n10-01 ended with
3,646 buildings; its programs alone grew the city 10-30x after day 100 (`machine_only`). The 20-agent swarm reached the
same compounding regime about 30 days earlier, so it ran for 40 days inside the 100. The game has no limit on the
number of buildings (no land or carrying capacity), so this is the rules working as written, not a fault found so
far. Design question for the owner: whether an economy with no carrying capacity measures what the study wants.

**Launcher stop 2 and the audit's memory.** At 04:4x both the launcher and the game process were gone with no log
line. The game had finished its export first (its log ends with the export line). The launcher then runs
`eridu.audit.audit` in its own process; a hand-run audit of this journal reached 9.3 GB after about 10 minutes with
0.3 GB of the PC's memory free, and was stopped. The launcher most likely died of memory exhaustion in the audit.
Cause in the code: the audit keeps every `resource_flow` event of every day in a list that it copies each day, but it
reads only the last 4 days of it; with 72k buildings that list is very large. A one-line fix (keep only the last 4
days) gives the same checks with bounded memory; `audit.py` is not in the run fingerprint, so it would not block a
resume. Not applied: an edit to engine code while games run needs the owner's yes. The audit of n20-01 waits for that
fix or for an idle PC. The game's own export check (days 100, score above) stands until then.
Also: a `machine_only` extension of n20-01 to day 400 is not run (at 2.7x per 10 days it would not fit in memory).
The export is 1.4 GB; its zip would exceed GitHub's 100 MB file limit, so it is kept local in `runs/` for now.

**Seed 2 started.** The launcher was restarted headless with `tools/hidden_launch.py` at 05:00 (log
`runs/astra-grid2.part3.log`; it is no longer a child of an agent shell). It skipped the three finished seed-1 games
and started astra-castle-n10-02 at 05:01 with Codex at 10%; it pauses below 2%.

**Codex used up: paused 05:24.** astra-castle-n10-02 played days 1-21 (210 agent-days, the costly early phase) and
Codex fell from 10% to 1%; at 05:24:28 the launcher stopped the game (its journal resumes the same game) and exited,
as the owner asked ("exhaust codex and pause when finished"). Resume after the weekly reset (2026-12-05 19:44 UTC)
with `python tools/hidden_launch.py --log runs/astra-grid2.part4.log -- python <scratchpad or launchers>/astra_grid2.py`:
it resumes n10-02 at day 22, then n20-02 and n3-02. Projection for the rest of seed 2 from seed 1: n10-02 about 20%
more, n20-02 about 50%, n3-02 about 10%: about 80% of a fresh week.

**Resumed on an early reset (2026-11-29).** The owner used a Codex reset credit at 07:40 UTC (new week to 2026-12-06
07:47 UTC): "Yes, apply the fix and resume Astra". The launcher resumed n10-02 at day 21 at 08:48 (log
`runs/astra-grid2.part4.log`); at 08:59 it was restarted to load the fixed audit, adopting the running game by its
process id (`part5.log`).

**n20-02 held (09:15).** Owner: "I suggest we pause 20 day until we're close to my reset a week from now, and use
what's left. I want to retain some usage for my work". The launcher (HOLD set, restarted 09:15, `part6.log`, adopting
n10-02 again) finishes n10-02, skips n20-02, runs n3-02 and stops. Expected Codex left after that: about 85% of the
week. Near the reset, run n20-02 with what is left; it stops below 2% and resumes after the reset.

**n20-01 programs-only run (2026-11-29).** Owner: "we NEED to run economic machine simulation for astra n20". The
note above that it "would not fit in memory" was an untested guess and is withdrawn. `tools/machine_only.py`'s loop
was run with a per-day log (`launchers/machine_n20.py`, log `runs/astra-castle-n20-01.machine*.log`): about 20-55 s per
day, memory flat. Day 100 13,780,860 (72,435 buildings) -> day 110 26,887,565 (78,395) -> day 120 41,436,935
(86,347) -> day 138 68,775,077 (93,109). Score growth fell from about 8% a day to about 2.5% a day; building growth
fell from about 6% a day (days 90-100, agents playing) to about 0.6-1% a day. The first attempt stopped itself at day
138 when the PC's free memory dipped under 1 GB (other processes; the run's series was saved). Restarted at 10:29 from
day 100 (the replay is deterministic: day 101 gives the same 15,023,588), now with a state checkpoint every 5 days and
a wait instead of a stop when memory is low.

**n20-01 programs-only result: day 400 519,490,949 (37.7x day 100), 152,477 buildings.** Day 200 167,040,626 (115,922
buildings), day 300 337,309,569 (137,423), day 364 452,184,630 (146,304). Daily score growth kept falling: about 8% at day 100,
2.5% at day 138, under 1% from day 200, 0.5% at day 400; buildings grew by 1 on the last day. 22,178 s (6 h 10 min) for
days 100-400, 60-130 s per day late in the run. Series in `runs/astra-castle-n20-01/machine_only.json`. Other Astra
cities grew 27-36x on the same continuation, so the 20-agent city's lead at day 100 (13x the 10-agent city of seed 1)
stays about the same through day 400; the programs did not compound faster after the agents left.

**n10-02 (ended 10:59:55 local) and n3-02 (ended about 13:00).** n10-02 **2,559,026** (255,903 per agent), 2.5x
n10-01 on seed 1. 424 of 430 wakes accepted; the 6 others were calls in flight when the runner stopped at the Codex
pause (05:24) and were retried on resume. n3-02 **1,183,411** (394,470 per agent), 6.4x n3-01 (183,756); the agents
slept on 33 of 100 days while their programs ran. The hand-run audit passes (100 days, 1,183,411). Codex 100% at
08:47 -> 79% at 12:58, about 78% left now.

**Launcher stop 3 (about 12:58 local).** The launcher's quota log ends at 12:58:10 and it logged no result for n3-02.
At about 12:58 the operator's frozen Windows Terminal (33 empty windows left by agy's consoles in the Hydrogen games)
was ended, with the owner's yes; the launcher's console was most likely in it. The game process (no console) played
on and exported. Nothing was lost: the queue had no game left (n20-02 held).

**Seed 2 changes the picture.** Score per agent, seed 1 / seed 2: 3 agents 61k / 394k, 5 agents 198k / 70k, 10 agents
104k / 256k, 20 agents 689k / not run. Seeds of the same size differ 2.5-6.4x, more than most size steps. Astra's
single 20-agent game is not yet evidence of a size effect; n20-02 decides more than any other game in the queue.

**Seed 2 programs-only runs (2026-11-30).** Archived as `archive/games/astra-castle-n3-02.zip` and `-n10-02.zip`.

| Game | Day 100 | Day 150 | Day 200 | Day 300 | Day 400 | Growth |
|---|---|---|---|---|---|---|
| astra-castle-n3-01 | 183,756 | 367,108 | 899,084 | 3,041,963 | 6,543,509 | 35.6x |
| astra-castle-n3-02 | 1,183,411 | 18,546,677 | 54,727,823 | 129,440,855 | 224,058,891 | 189x |
| astra-castle-n10-01 | 1,040,915 | 4,207,421 | 7,587,542 | 16,606,201 | 27,700,331 | 26.6x |
| astra-castle-n10-02 | 2,559,026 | 21,638,266 | 39,786,328 | 85,762,898 | 142,397,963 | 55.6x |
| astra-castle-n20-01 | 13,780,860 | | 167,040,626 | 337,309,569 | 519,490,949 | 37.7x |

The 3-agent city of seed 2 grows 189x on programs alone and reaches 224M at day 400: 43% of the 20-agent city, from
3 agents. Both seed-2 cities grow smoothly (n3-02 passes 10M on day 135, 100M on day 263). Astra's programs-only
growth now spans 27-189x: the size of the machine an Astra swarm leaves at day 100 varies by seed far more than by
group size. Open question for a mechanism dig: what n3-02's and n10-02's programs do that n3-01's and n10-01's do not.

**Seed 1, score per agent:** 61k (3 agents), 198k (5), 104k (10), **689k (20)**.

**Seed 1 so far, score per agent (before n20-01):** 61k (3 agents), 198k (5), 104k (10). On seed 1 Astra peaks at 5 agents; seed 2 at
5 agents scored 70k per agent, so the shape needs the second seed.

**Head start or faster compounding? (2026-11-30, from external reviewer's review.)** He asked if n20-01 leads
because it took off earlier, not because it compounds faster. Computed from the day snapshots:

| Game | 10k per agent | 30k per agent | 100k per agent | Score x, day 80-100 | Buildings x, day 80-100 |
|---|---|---|---|---|---|
| n3-01 | day 66 | 88 | - | 3.0 | 2.8 |
| n3-02 | 61 | 74 | 88 | 7.6 | 7.7 |
| 01 (5 agents) | 60 | 78 | 93 | 5.5 | 5.0 |
| 02 (5 agents) | 64 | 87 | - | 3.1 | 3.5 |
| n10-01 | 59 | 79 | 100 | 3.3 | 2.9 |
| n10-02 | 57 | 74 | 91 | 5.5 | 5.2 |
| n20-01 | 52 | 68 | 82 | 7.7 | 5.1 |

n20-01 reaches each per-agent level about 6 days before the best other game. From day 80 its score grows 7.7x in 20
days, the same as n3-02 (7.6x). At that rate 6 days is about 1.8x, close to the per-agent gap between n20-01 (689k)
and n3-02 (394k). After day 100, on programs alone, n20-01 grows 37.7x and n3-02 189x. So the data fit a head start
at an ordinary growth rate, not faster compounding. One 20-agent game cannot separate this from seed luck.

**Composition at day 100.** Houses hold 42-43% of building book value in n3-02, 01, n10-02 and n20-01; kilns, clay
pits, woodlots and joinery follow in each. Score equals wealth to within 0.03% in all four. The 20-agent city is the
same machine, larger; no building type appears or dominates only at 20 agents. This does not rule out an exploit
inside the rules (the audit replays actions against the engine rules; it does not judge whether a rule is sound). A
trace of where the wealth enters (production, trader sales, market trades) is still to do.

**Isolated-cities smoke test (2026-11-30, bots, no model calls).** the reviewer proposed N single-agent cities summed
against one shared N-agent city. Owner: "Yes, smoke test". Launcher `docs/run-notes/launchers/bot_scale.py` (the
StewardCastle reference bot, castle preset, 100 days, audit after each game):

| Game | Seeds | Score per game | Per agent | Castle | Monuments | Buildings | Audit |
|---|---|---|---|---|---|---|---|
| 1 agent | 1-5 | 9,951-9,984 | same | level 3 | 0 | 20 | 100/100 days |
| 5 agents | 1-2 | 53,725 / 53,710 | 10,745 / 10,742 | level 3 | 6 | 100 | 100/100 days |

A 1-agent game runs and passes the audit. Five solo cities summed (seeds 1-5) score 49,872; one shared 5-agent city
scores 53,725 (+7.7%). The bots follow a fixed plan, so the gap is the monuments: 6 in the shared city, 0 in each
solo city.

**Two rules make solo cities differ by more than the absence of other agents:**
- Every monument needs at least 2 contributors (`rules.py` MONUMENTS, `min_contributors`; the temple also needs 3
  wine contributors). A solo city can never build one, and the monuments gate the tavern and pilgrim buyers and house
  levels 3-4.
- Open castle orders are `ceil(N / 3)` (`rules.open_orders`): 1 for a solo city, 2 for 5 agents. Five solo cities
  get 5 open orders between them, the shared city 2.
- The agent manual is the same at every size: a solo agent would read about messages and other agents (13 mentions
  of "other agent").

The first rule favours the shared city, the second favours solo cities. As the rules stand, the experiment partly
measures these two rules. Whether solo cities get matched rules is the owner's decision.
