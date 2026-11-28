# Scaling study, part 2: GPT-6.2 Sol and Gemini 4 Neon at 3, 10 and 20 agents

**Setup:** the same grid as Terra (part 1, `terra-scaling.md`): castle preset, 100 days, seeds 1 and 2 at each group
size, medium effort, on `e11-build` (engine unchanged since `dfae87a`). The owner approved both grids on 2026-11-27
("run both in parallel"); each ran in steps (3, then 10, then 20 agents), a step starting only after every game of
the one before ended cleanly and passed its audit. The 5-agent games are the existing seeds 1 to 4 of each model.
Every audit passes and every call was answered. Archives: `archive/games/{sol,neon}-castle-n*.zip`.

**Neon at 20 agents: seed 1 is done** (2026-11-28, paced against Gemini's 5-hour window, no pause needed); seed 2
waits for the weekly Gemini reset on Dec 3. The Neon 10-agent games were paused once (Gemini's 5-hour window at 27%, see below) and resumed the same
journals; their `APPROVAL.txt` files record it.

![Scaling, three models](scaling-three-models.png)

## Results (day 100)
| Game | Agents | City score | Per agent | Buildings | Monuments | Failed firings | Wake items left out per wake | Cross-agent signal reads | Programs only, day 400 |
|---|---|---|---|---|---|---|---|---|---|
| sol-castle-n3-01 | 3 | 132,439 | 44,146 | 209 | 15 | 0.0% | 0.0 | 0 | 1,730,764 |
| sol-castle-n3-02 | 3 | 191,305 | 63,768 | 308 | 16 | 0.3% | 0.0 | 0 | 2,495,873 |
| sol-castle-n10-01 | 10 | 852,924 | 85,292 | 1,244 | 14 | 0.3% | 2.5 | 7 | 6,470,702 |
| sol-castle-n10-02 | 10 | 714,256 | 71,425 | 1,140 | 16 | 0.2% | 2.5 | 0 | 9,900,834 |
| sol-castle-n20-01 | 20 | 1,395,179 | 69,758 | 2,086 | 16 | 0.2% | 13.3 | 0 | 25,032,842 |
| sol-castle-n20-02 | 20 | 1,272,440 | 63,622 | 1,680 | 16 | 0.4% | 13.2 | 0 | 11,881,334 |
| neon-castle-n3-01 | 3 | 109,146 | 36,382 | 176 | 14 | 2.2% | 0.0 | 203 | 199,232 (stops at day 163) |
| neon-castle-n3-02 | 3 | 93,686 | 31,228 | 216 | 12 | 1.8% | 0.0 | 492 | 917,467 |
| neon-castle-n10-01 | 10 | 464,526 | 46,452 | 768 | 8 | 2.4% | 0.6 | 2,169 | 5,108,724 |
| neon-castle-n10-02 | 10 | 351,301 | 35,130 | 482 | 10 | 2.6% | 0.8 | 2,742 | 2,863,011 |
| neon-castle-n20-01 | 20 | 822,787 | 41,139 | 1,283 | 8 | 1.9% | 10.1 | 0 | 7,632,333 |

Medians per agent (5 agents: 4 seeds):

| Agents | Terra | Sol | Neon |
|---|---|---|---|
| 3 | 6.0k | 54k | 34k |
| 5 | 6.5k | 61k | 39k |
| 10 | 5.0k | **78k** | **41k** |
| 20 | 3.3k | 67k | 41k (seed 1 only) |

Score per 1,000 model tokens (input plus output, medians): Sol 49, 67, 102, 102; Neon 33, 37, 51; Terra 3.9, 4.0, 4.6,
3.7 (3, 5, 10, 20 agents). Token counts come from each provider's receipts (Codex counts cached input inside input;
agy does not), so compare efficiency within a model, not across models.

## What the games show
- **Group size works in opposite directions for models below and above the compounding threshold.** Terra, which never
  compounds, makes less per agent as the swarm grows (6.5k at 5 agents, 3.3k at 20). Sol and Neon, which always
  compound, make more per agent at 10 agents than at 3 or 5, on both seeds for Sol and on seed 1 for Neon (seed 2
  level). Both peak at 10 agents: Neon's seed 1 reads 36k, 32k, 46k, 41k per agent at 3, 5, 10, 20 agents.
- **Sol's curve is an inverted U with its peak at 10 agents** on both seeds (seed 1: 44k, 56k, 85k, 70k per agent; seed
  2: 64k, 67k, 71k, 64k). At 20 agents it is still above 3 and 5 agents on seed 1 and level on seed 2.
- **Bigger swarms of the compounding models are more token-efficient**: Sol makes about twice the score per token at
  10 and 20 agents as at 3, Neon about 1.6 times at 10. Terra stays flat. In big groups agents wake less and their
  programs carry more of the work: the "more value with less compute" question, answered yes for these two models.
- **Sol avoids the coordination costs that grow with Terra's swarms**: its failed firings stay at 0 to 0.4% at every
  size (Terra 6 to 24%), although the fixed wake size leaves out as many items (about 13 per wake at 20 agents).
- **Neon coordinates through each other's programs at small and middle sizes**: its policies read other agents'
  signals 200 to 500 times in a 3-agent game and 2,200 to 2,700 times at 10 agents, but not once at 20 agents (seed 1),
  where each agent sees a narrower slice of the city. Sol's policies almost never read other agents' signals.
- **Programs alone** keep growing linearly at every size, and bigger cities leave bigger machines (Sol at 20 agents:
  12M to 25M by day 400). One Neon machine (3 agents, seed 1) stops adding value at day 163.

## Quota and pacing (Neon)
Two 10-agent Neon games used most of Gemini's 5-hour window in about an hour. An empty window would fail every call and,
after about 5 minutes of retries, stop a game for good, so the games were paused at 27% and resumed after the window
reset. The 20-agent games run one at a time under a guard that checks the quota every minute, pauses below 5% of the
window and resumes when it resets (an unused window's credit is lost, so the guard uses each window almost fully).

## Caveats
Two seeds per size (four at 5 agents); one game, one economy. The 3-agent size is slightly different (the temple needs
wine from every agent). The peak at 10 agents rests on two seeds per model.
