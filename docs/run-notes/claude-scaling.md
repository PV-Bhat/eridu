# Claude scaling grid and isolated Opus cities (2026-11-30 / 12-01)

Owner, 2026-11-30 ~23:00 local: "Opus grid + some Fable"; 2026-12-01 ~00:10: "Yes, add wave 3 if it fits before the
reset". Castle preset, 100 days, medium effort, headless. Launcher `launchers/claude_grid.py` (phases 1-4). Engine
commit 01ce857 (v11; monument contributor minimums capped at the seat count, which changes play only at 1-2 agents).
The 5-agent games opus-castle-01/02 and fable-castle-01 ran 2026-11-26 on dfae87a; no engine commit between the two
changes play at 3 or more agents. Every game reached day 100 and passed the audit; every wake returned (transport ok).

## Scaling grid

| Game | Agents | Score | Per agent | Wakes | Output tokens | Cost (USD) | Score per USD |
|---|---|---|---|---|---|---|---|
| opus-castle-n3-01 | 3 | 7,910 | 2,636 | 83 | 75,072 | 4.09 | 1,935 |
| opus-castle-n3-02 | 3 | 10,138 | 3,379 | 97 | 74,919 | 4.42 | 2,292 |
| opus-castle-01 | 5 | 9,502 | 1,900 | 121 | 64,328 | 5.27 | 1,801 |
| opus-castle-02 | 5 | 6,352 | 1,270 | 127 | 67,284 | 5.53 | 1,148 |
| opus-castle-n10-01 | 10 | 16,920 | 1,692 | 179 | 89,869 | 6.87 | 2,463 |
| opus-castle-n10-02 | 10 | 13,491 | 1,349 | 161 | 63,788 | 5.59 | 2,412 |
| opus-castle-n20-01 | 20 | 22,265 | 1,113 | 284 | 135,178 | 11.35 | 1,961 |
| opus-castle-n20-02 | 20 | 18,153 | 907 | 287 | 138,289 | 10.85 | 1,674 |
| fable-castle-n3-01 | 3 | 36,862 | 12,287 | 123 | 114,019 | 13.86 | 2,659 |
| fable-castle-n3-02 | 3 | 12,151 | 4,050 | 79 | 74,381 | 7.33 | 1,658 |
| fable-castle-01 | 5 | 32,109 | 6,421 | 119 | 129,184 | 13.69 | 2,345 |
| fable-castle-02 | 5 | 30,739 | 6,147 | 194 | 187,269 | 22.18 | 1,386 |
| fable-castle-n10-01 | 10 | 61,134 | 6,113 | 274 | 229,928 | 26.73 | 2,287 |
| fable-castle-n10-02 | 10 | 67,540 | 6,754 | 274 | 249,137 | 30.69 | 2,201 |
| fable-castle-n20-01 | 20 | 110,585 | 5,529 | 462 | 406,595 | 48.52 | 2,279 |

Cost is the CLI's own cost_usd per call (cache reads included), the best compute measure for Claude games.

**Opus loses score per agent as the group grows**, on both seeds: about 3.0k (3 agents), 1.6k (5), 1.5k (10) and
1.0k (20). All of it is far below the StewardCastle bot (about 10.7k per agent). Opus wakes rarely (83-287 wakes for
300-2,000 agent-days) and writes short replies. Fable holds about 6.1-6.8k per agent from 5 to 10 agents and
5.5k at 20 (one seed); its two 3-agent seeds differ 3x. Fable's score per dollar is flat across sizes (about
2,200-2,300 from 5 to 20 agents, seed 1).

## Isolated cities (Sebastian Loeschcke's proposal)

Five 1-agent Opus cities on the same seed, summed, against the one 5-agent Opus city on that seed.

| Seed | 5 solo cities (each) | Solo sum | Solo cost | Shared 5-agent city | Shared cost | Score ratio | Score per USD |
|---|---|---|---|---|---|---|---|
| 1 | 6,671 / 2,315 / 24,948 / 14,227 / 12,449 | 60,610 | 9.55 | 9,502 | 5.27 | 6.4x | 6,348 vs 1,801 |
| 2 | 19,172 / 31,988 / 15,089 / 9,410 / 3,400 | 79,059 | 9.46 | 6,352 | 5.53 | 12.4x | 8,359 vs 1,148 |

Wakes are similar (146 and 138 solo against 121 and 127 shared) but a solo agent writes about 3x the output per wake,
so the solo cities cost about 1.75x as much. Per dollar they still make 3.5-7x more.

Monuments explain much of it. The shared Opus cities built none (a monument needs 2 contributors there). The solo
cities built 0-7 each (one agent may build them alone since 01ce857); the two solo cities with no monument scored
lowest (2,315 and 3,400). The bots show the rules themselves do not favour solo cities: StewardCastle scores 50,570
for five solo cities against 53,725 for one 5-agent city.

**Inequalities that remain:** five solo cities get 5 open castle orders, the shared city 2 (`ceil(N / 3)`); the solo
manual still describes other agents. The shared 5-agent games are 2 seeds; more seeds and another model (Astra,
which builds every monument in shared cities) are needed before calling this a property of swarms rather than of Opus.

## Usage

Weekly Claude usage went from 69% to 95% over the four phases (Fable bucket 40% to 80%). Measured per agent-game:
Fable about 0.5% of the week and 2.7% of a 5-hour window, Opus about 0.05% and 0.4%. The 5-hour window, not the
week, set the pace: phase 2 used 48% of one window, so the Fable 10- and 20-agent games waited for the 03:50 reset.
The 20-agent Fable game seed 2 was not run (it would have passed the weekly limit).
