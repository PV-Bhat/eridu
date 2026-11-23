# Four models, 50 days, the E8 manual (2026-11-23)

Same setup for all: 5 agents, 50 days, thrift at price 1, seed 1, the E8 manual, rule fingerprint `e4a6acfc…`. Each run is one game. Sol's details and the Sol/Hydrogen comparison are in `thrift-50-days.md`; Sol's game was lengthened from 20 to 50 days on day 9, the other three were 50 days from day 1.

| model | score | wealth gained | credits | wakes (of 250) | score per credit |
|---|---|---|---|---|---|
| **Gemini 4 Neon** | **20837** | 20989 | **152** | **148** | **137** |
| GPT-6.2 Sol | 19811 | 20016 | 205 | 200 | 97 |
| GPT-6.2 Astra | 17779 | 18034 | 255 | 250 | 70 |
| Gemini 4 Hydrogen | 8746 | 9002 | 256 | 250 | 34 |
| Steward bot (reference) | 5215 | 5715 | 500 | 250 | 10 |

| score by day | 10 | 20 | 30 | 40 | 50 |
|---|---|---|---|---|---|
| Neon | 963 | 3323 | 7291 | 13234 | 20837 |
| Sol | 851 | 2570 | 5653 | 11447 | 19811 |
| Astra | 822 | 2769 | 5964 | 11087 | 17779 |
| Hydrogen | 544 | 1611 | 3369 | 5913 | 8746 |

## Four ways to run the economy

| | Neon | Sol | Astra | Hydrogen |
|---|---|---|---|---|
| sleeps | **70** | 27 | 0 | 0 |
| policy firings | 0 | 70 | **134** | 0 |
| direct messages | **17** | 225 | 324 | 224 |
| board posts | 144 | 172 | (many) | 245 |
| refused actions | **43** | 96 | 340 | 434 |
| castle orders closed | 69 | 62 | 66 | 62 |
| trader sales | 7 | 17 | 8 | 11 |
| buildings at the end | 61 | 76 | 42 | 58 |
| effort | low on 143 of 148 | low on 195 of 200 | low on 245 of 250 | low on 244 of 250 |

- **Neon: quiet sleepers.** No policies at all. Agents slept in turns (one-day to three-day naps, all woken on schedule), so on many days only one or two seats woke. They coordinated through board posts and listings (74 listing changes), almost never by direct message (17 in 50 days), and wasted very few actions. The least compute and the highest score.
- **Sol: builders and flows.** A few standing cloth policies, scheduled sleepers, and one agent that stayed awake as the builder (34 buildings, the first annexes). Many messages.
- **Astra: a supply web that never sleeps.** The most automation of any model (6 gift policies across three agents, 134 firings), but every agent woke every day, and it wasted the most actions (empty listings taken again and again). It upgraded instead of spreading out (42 buildings).
- **Hydrogen: everything by hand.** No sleep, no policies, the most refused actions. Half the others' value.

## What this says about the research question

- The two leaders saved compute in opposite ways: Neon by sleeping and keeping quiet, Sol by sleeping plus a little automation. Astra automated the most but saved nothing, because its policies could only give fixed gifts while selling, delivering and building still needed a wake.
- No model raised its effort, and none built a machine that runs the economy: today's policies cannot carry that (they cannot build, deliver, sell or compute amounts). Proposal E10 (`docs/proposals/economic-machines.md`) gives policies that power, per the owner's intent; these four runs are the baseline it should beat.
- One game per model on one seed: the order of Neon, Sol and Astra (within 15 % of each other) is not established; Hydrogen's gap is large.
