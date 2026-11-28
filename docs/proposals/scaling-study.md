# Proposal: the scaling study (draft for the owner, 2026-11-27, revised the same day)

## How it connects to Eridu
Eridu's question (decision E7): **do smarter swarms build coordination structures that create more economic value
with less compute?** The castle preset (E11) gives a game where that is measurable: agents write programs, the city
compounds when a model gets a building loop going, and every token is recorded.

The scaling study asks the same question along three axes, all on the castle preset, the same seeds and the same
manual:

| Axis | Question | What changes |
|---|---|---|
| **Group size** | Does a swarm of the same model make more per agent as it grows? | 3, 5, 10, 20 agents |
| **Capability** | Where does the compounding loop appear, and does a better model use a bigger swarm? | models from weak to strong |
| **Compute** | How much value per token does each setup produce? | measured, not set |

The rules are neutral to group size: a fixed bot strategy earns the same per agent at 5, 10 and 20 agents (10,745,
10,795, 10,817). So a change in score per agent with N measures coordination, not the rules.

## Hypotheses
1. **Swarm behaviour appears only above a capability threshold** (the owner, 2026-11-27: "agentic swarm behavior is
   currently only visible in the larger models"). Below it, no group size starts the compounding loop.
2. **Above the threshold, per-agent value against group size is an inverted U**, and the peak moves to larger groups
   for stronger models.
3. **Code reuse (the library) appears only in larger groups**, where more authors make importing worth it.
4. **Programs alone grow linearly** at every size: agents, not programs, keep the city compounding.

The game is its own measure: Opus scores 48 on the Artificial Analysis index but never compounded here, while Sol (52)
and Neon (55) always did. So the threshold is placed by playing, not by the index.

## Models (Artificial Analysis Intelligence Index, medium effort unless noted)
| Model | Index | Where | Role |
|---|---|---|---|
| GPT-6.2 Sol | 52 | Codex | **main group-size grid** (compounds on all 4 seeds at 5 agents) |
| GPT-6.1 Terra | 38 | Codex | **main group-size grid**, if it compounds at 5 agents |
| Gemini 4 Neon | 55 | agy | group-size grid (Gemini quota allowing) |
| GPT-6 Luna | weak | Codex | floor point: completes one family's ladder (Luna, Terra, Sol, Astra) |
| Qwen 3.8 27B (xhigh) | 20 | Colab G4 | threshold test |
| Inkling 2 Mini | 20 | Colab G4 | threshold test |
| Gemma 4 31B (dense) | 4 | Colab G4 | threshold test (0% on the agentic terminal benchmarks) |

Open models first get a 5-day check and one 5-agent game each. They join the group-size grid only if they compound;
otherwise they mark where the threshold is, which is a result in itself, at a fraction of the credits.

## Measures
Days to each milestone (1k, 10k, 100k, also per agent), score per agent, tokens per point, failed firings, wake items
left out, library imports, monuments, and the programs-only continuation (`tools/machine_only.py`). Charts:
`tools/score_curves.py`, log scale.

## Phases
| Phase | What | Cost | Needs |
|---|---|---|---|
| A | Terra 5 agents (seeds 1, 2) and Luna 5 agents (seed 1): where is the OpenAI threshold? | Codex quota | yes on the list |
| B | Sol at 3, 10, 20 agents (seeds 1, 2); Terra the same if it compounds | Codex quota | yes per batch |
| C | OpenAI-compatible backend in `eridu/llm.py` (Neon builds, Sol reviews), then the Colab harness on a G4 | about 10 units for the smoke session | go to build; yes per GPU session |
| D | Open models: 5-day check, then one 5-agent game each; a grid only for those that compound | about 60 to 150 units, more for any grid | yes per batch |
| E | Neon at 3, 10, 20 agents | about 50% of a Gemini week | yes per batch |
| F | Analysis: per-agent curves by model, threshold chart, run note | none | none |

Phases A and B need no engine work and can start at once; C runs in parallel.

## Open decisions for the owner
1. Group sizes: 3, 5, 10, 20 (proposed), or also 2.
2. Effort: every model starts at medium, and the game's own effort choice maps to the model's reasoning setting.
3. Seeds: 2 per cell, a third where two seeds disagree.

## Later
The neural twins (two linked 4B models, link on against link cut) and Bonsai (a 1.6-bit Qwen against the full one)
as side studies.
