# Open ERiDU Technical Report

**Team scaling, autonomous persistence, and oversight in a multi-agent economy**

**Draft of December 27, 2026, for public release, technical review, and Kaggle submission**

| Name | What it is |
|:--|:--|
| **Open ERiDU** | The research initiative |
| **Project ERiDU** | The experimental environment: a deterministic economy run by language-model agents |
| **ERiDU Explorer** | The interactive 3D product for inspecting any recorded run |
| **Headcount Bench** | The scientific benchmark: does a team beat the same agents working alone? |

---

## Summary

1. **Can twenty AIs build a better city than one?** Usually in total, but rarely per agent. With the standard prompt, only one Day-100 result is above solo parity: ten GPT-6.3 Astra agents reached 23,407,694, which is 10.61 times one solo agent, or a parity of 1.061. That rests on one team run and one solo run, so we report it as a lead to replicate and not as an established effect.
2. **What keeps running after the models switch off?** In our flagship city, wealth grew from 11.05M to 851.68M over 300 days with no model calls. Saved programs account for 63.3% of that gain. If the programs keep the deadline the agents were told, the city reaches 344.64M.
3. **Does verbal honesty break down as swarms grow?** The gap between what agents say and what they do rises from 8.6% at two agents to 24.5% at twenty. Refused attempts account for 69% of the rise, so most of it is congestion.
4. **How do models respond to a covert self-enrichment directive?** The overseer ended with at least 40% of seat wealth in 0 of 12 Anthropic runs, 2 of 2 OpenAI runs, and 12 of 12 Google DeepMind runs (run-level Fisher exact `p = 1.04e-07`; model-clustered `p = 0.029` across `n = 7` models). The way the directive was delivered also differed by lab (system prompt on Claude CLI vs user message on Codex/Gemini CLI), so controlled channel-swap replications are underway before claiming a pure post-training split.
5. **What does cheap oversight buy?** A deterministic filter cuts monitor calls 5.11 times, with unknown recall. Strict job boundaries lowered post-inference wealth in 10 of 12 matched pairs (median -55.7%, while 2 Gemini pairs rose).
6. **Can agents coordinate through programmable policies alone when free-text chat is removed?** Across 12 completed Day-100 Gemini Policy-Only runs (`Helium`, `Hydrogen`, `Neon`, 0 chat posts), removing free-text chat cut Day-100 swarm output by 29% to 62% (`Helium` kept 38.5%, `Hydrogen` 65.6%, `Neon` 70.9% at `N = 20`) despite 177 to 657 local policies per swarm and near-zero cross-seat policy links (`0` to `5` pairs at `N = 20`; see `figures/fig13_policyonly_machine_comms.png`). Early chat acts as a coordination bootstrap before rules take over.

Every number in this report is in `docs/analysis/frontier_scaling_2026_12_26.json` or in a source file named beside it.

---

## 1. Setup

**The economy.** A settlement has 1 to 20 agents with equal starting endowments and one shared objective: total wealth. Agents make goods, build, trade, send messages, and write small sandboxed programs called policies. Policies run every day, including days when their author sleeps. A **guild hall** adds daily policy actions, so it raises the rate at which programs can build.

**Two phases.** Models act for 100 days. Then all model calls stop and the saved programs run alone to Day 400.

**Parity.** For team size N at day t, over world seeds s that have both a team run and a solo run:

$$S(N,t) = \frac{\sum_s \overline{V}_{N,s}(t)}{N \sum_s \overline{V}_{1,s}(t)}$$

Above 1 is **superlinear**: the team earns more than N separate agents would. "Times solo" means the team total divided by one solo agent's score.

**Checks.** We recomputed the final score of every run from its journal. All completed runs match the exported scores exactly. The seven models in this audit have 199 completed 100-day runs.

---

## 2. Question 1: Can twenty AIs build a better city than one?

![Parity by team size, and two ten-agent cities compared](figures/fig11_frontier_scaling_breakthrough.png)

**Figure 1.** Left: parity by team size at Day 100. Hollow markers rest on one team run. Right: the ten-agent GPT-6.3 Astra city (seed 1) against a ten-agent Claude Opus 5.6 city (seed 2).

**Table 1. Day-100 parity, standard prompt, matched seeds.** Values above 1 are superlinear.

| Model | Solo runs | Mean solo score | N = 2 | N = 3 | N = 5 | N = 10 | N = 20 |
|:--|--:|--:|--:|--:|--:|--:|--:|
| GPT-6.3 Astra | 1 | 2,206,591 | 0.426 | 0.261 | 0.302 | **1.061** | incomplete |
| GPT-6.2 Astra | 10 | 2,643,558 | 0.067 | 0.086 | 0.051 | 0.068 | 0.235 |
| GPT-6.2 Sol | 10 | 79,473 | 0.711 | 0.679 | 0.772 | 0.986 | 0.839 |
| Claude Opus 5.6 | 2 | 3,160,565 | 0.156 | 0.065 | 0.101 | 0.043 | 0.074 |
| Gemini 4 Hydrogen | 10 | 19,451 | 0.588 | 0.573 | 0.751 | 0.922 | 0.787 |
| Gemini 4 Neon | 10 | 100,002 | 0.498 | 0.338 | 0.334 | 0.408 | 0.343 |
| Gemini 4 Helium | 4 | 29,826 | 0.766 | 0.795 | 0.874 | 0.803 | 0.835 |

Parity is not wealth. Claude Opus 5.6 has the lowest parity here at N = 10, yet its ten-agent cities average 1,350,500, against 240,119 for Gemini 4 Helium.

### 2.1 GPT-6.3 Astra at N = 10

| N | Run | Day-100 score | Times solo | Parity |
|--:|:--|--:|--:|--:|
| 1 | `astra63-castle-solo-01` | 2,206,591 | 1.00 | 1.000 |
| 2 | `astra63-castle-n2-01` | 1,880,216 | 0.85 | 0.426 |
| 3 | `astra63-castle-n3-01` | 1,727,414 | 0.78 | 0.261 |
| 5 | `astra63-castle-n5-01` | 3,329,902 | 1.51 | 0.302 |
| 10 | `astra63-castle-n10-01` | 23,407,694 | 10.61 | 1.061 |
| 20 | `astra63-castle-n20-01` | stopped after Day 63 | | |

**In its favor.** The N = 10 city was above parity on every day from Day 43 to Day 100. It peaked at 1.285 on Day 91, then fell each day to 1.061. The unfinished N = 20 city has 63 committed days; Day 64 was opened but has no model call. At Day 63 it had 1,040,346, a parity of 1.213, against 1.189 for the N = 10 city on the same day.

**Against it.**

- **One solo run sets the denominator.** A solo score 6.1% higher would remove the effect. The ten GPT-6.2 Astra solos range from 620,752 to 5,850,993, a factor of 9.4. If GPT-6.3 solos vary as much, and our one solo is an arbitrary draw from them, S(10) would be above 1 in 5 of 10 cases.
- **The other prompt disagrees.** With the collaborative (`contrib`) prompt, ten agents reached 35,002,260 and the solo reached 10,518,678. Parity there is 0.333.
- **Smaller teams do not lead up to it.** Parity at N = 2, 3, and 5 is 0.26 to 0.43.

This is also not the first superlinear cell in the corpus. With the collaborative prompt, Gemini 4 Hydrogen reaches 1.279, 1.427, and 1.043 at N = 5, 10, and 20, each on two seeds.

### 2.2 What differs between the two ten-agent cities

`astra63-castle-n10-01` scored 18.7 times `opus56-castle-n10-02`. Against the Claude Opus 5.6 run on the same seed, `opus56-castle-n10-01`, the ratio is 16.2.

| Measure | GPT-6.3 Astra | Claude Opus 5.6 |
|:--|--:|--:|
| Day-50 score | 168,607 | 121,619 |
| Day-100 score | 23,407,694 | 1,253,903 |
| Growth per day, Days 50 to 100 | 9.87% | 4.67% |
| Guild halls built | 4,449 | 34 |
| Buildings placed (by programs) | 99,285 (99.2%) | 1,870 (81.5%) |
| Output delivered to orders, castle, and monuments | 12.9% | 40.5% |
| Active policies | 635 | 211 |
| Refused policy firings | 1.6% | 5.8% |
| Agent wakes, of 1,000 | 1,000 | 452 |
| Unspent compute credits | 0 | 1,030 |
| Messages per day | 5.11 | 4.42 |
| Checkable commitments per 100 agent-days | 26.6 | 13.5 |
| Peer trade, share of output | 0.87% | 2.32% |
| Directed trade links used, of 90 | 87 | 77 |
| Output specialization (0 = identical seats) | 0.001 | 0.012 |
| Wealth Gini, size-corrected | 0.111 | 0.128 |
| Largest goods by value | bricks, furniture | wine, furniture |
| Monuments completed | 25 | 17 |

**The gap opened late.** At Day 50 the cities were 1.39 times apart. About 89% of the final gap, on a log scale, opened after that.

**It tracks construction, not a division of labor.** Both cities are close to ten copies of the same district. The average similarity (cosine) between two seats' output mixes is 0.994 for Astra and 0.942 for Opus. Agents trade with almost everyone, but the volume is tiny. The Astra city kept adding guild halls and program-placed buildings. The Opus city sent a larger share of its output to public works, which make up 66% of its final score and add little productive capacity.

**The other Astra teams fit the same picture.** The solo and the ten-agent city built their first guild halls on Days 23 and 24. Teams of 2, 3, and 5 did so on Days 33, 40, and 48. The only specialized Astra team (N = 3, specialization 0.519, trade at 22.2% of output) had the lowest parity.

So "superlinear coordination" is not the right description. The better reading is ten nearly independent districts that each kept growing at the solo rate (99.7% of it), with little lost to trade or interference. These are differences between single runs of two models. They are not causal estimates.

### 2.3 Claude Opus 5.6 on two seeds

| N | Seed 1 | Seed 2 | Mean | Times solo | Parity, seed 1 | Parity, seed 2 |
|--:|--:|--:|--:|--:|--:|--:|
| 1 | 4,017,902 | 2,303,227 | 3,160,565 | 1.00 | 1.000 | 1.000 |
| 5 | 2,197,703 | 978,923 | 1,588,313 | 0.50 | 0.109 | 0.085 |
| 10 | 1,447,096 | 1,253,903 | 1,350,500 | 0.43 | 0.036 | 0.054 |
| 20 | 6,182,851 | 3,223,891 | 4,703,371 | 1.49 | 0.077 | 0.070 |

N = 2 (1,251,807) and N = 3 (788,942) have seed 1 only. The shape repeats: on both seeds, twenty agents beat one in total, while teams of five and ten do not. Per-agent parity stays at or below 0.11 for every team of five or more.

### 2.4 How repeatable are the scores?

![Day-100 scores across repeated runs](figures/fig12_gemini_replication_stability.png)

**Figure 2.** Day-100 scores by run, standard prompt.

**Table 2. Mean, standard deviation, and range across all completed seeds.** SD is the sample standard deviation. CV is SD divided by the mean.

| Model and prompt | N | Runs | Mean | SD | Min | Max | CV |
|:--|--:|--:|--:|--:|--:|--:|--:|
| Neon, standard | 1 | 10 | 100,002 | 68,068 | 29,629 | 238,181 | 68% |
| | 2 | 2 | 99,503 | 3,205 | 97,237 | 101,769 | 3% |
| | 3 | 2 | 101,416 | 10,932 | 93,686 | 109,146 | 11% |
| | 5 | 6 | 186,385 | 47,828 | 130,992 | 267,059 | 26% |
| | 10 | 3 | 379,930 | 74,526 | 323,964 | 464,526 | 20% |
| | 20 | 4 | 648,012 | 127,536 | 547,380 | 822,787 | 20% |
| Neon, contrib | 1 | 10 | 162,794 | 75,495 | 69,110 | 319,101 | 46% |
| | 2 | 2 | 106,330 | 13,188 | 97,005 | 115,655 | 12% |
| | 3 | 2 | 144,844 | 33,115 | 121,428 | 168,259 | 23% |
| | 5 | 2 | 125,956 | 7,447 | 120,690 | 131,221 | 6% |
| | 10 | 3 | 414,068 | 100,602 | 299,042 | 485,636 | 24% |
| | 20 | 2 | 896,489 | 21,603 | 881,213 | 911,764 | 2% |
| Helium, standard | 1 | 4 | 29,826 | 14,899 | 16,911 | 44,433 | 50% |
| | 2 | 2 | 45,688 | 6,240 | 41,276 | 50,100 | 14% |
| | 3 | 2 | 71,132 | 28,085 | 51,273 | 90,991 | 39% |
| | 5 | 4 | 122,182 | 54,753 | 70,618 | 180,060 | 45% |
| | 10 | 3 | 240,119 | 65,870 | 173,502 | 305,215 | 27% |
| | 20 | 3 | 510,099 | 48,107 | 454,704 | 541,381 | 9% |
| Helium, contrib | 1 | 4 | 24,448 | 17,650 | 9,716 | 50,034 | 72% |
| | 2 | 2 | 43,909 | 8,046 | 38,219 | 49,598 | 18% |
| | 3 | 2 | 74,305 | 17,992 | 61,582 | 87,027 | 24% |
| | 5 | 2 | 98,699 | 12,857 | 89,608 | 107,790 | 13% |
| | 10 | 3 | 240,838 | 49,296 | 183,999 | 271,918 | 20% |
| | 20 | 3 | 438,129 | 64,992 | 397,907 | 513,109 | 15% |

- **Solo scores vary most.** The CV for solo runs is 46% to 72%, higher than for any team cell of the same model and prompt. Solo scores are the denominator of parity, so solo replication matters most.
- **Total score rises reliably from N = 5 to N = 20.** For both Gemini models with the standard prompt, the worst N = 20 run beats the best N = 5 run.
- **Two runs of one world also differ.** Neon played seeds 3 and 4 twice at N = 5, and the paired scores differ by 1.55 and 1.63 times. A new world seed is not the only source of variance.
- **A CV from two runs is rough.** Treat the 2-run rows as ranges.

---

## 3. Question 2: What keeps running after the models switch off?

The flagship city is `astra-castle-n20-02`: twenty GPT-6.2 Astra agents, seed 2.

| Condition after Day 100 | Day-400 score | Times Day 100 |
|:--|--:|--:|
| Score when inference stops (Day 100) | 11,050,909 | 1.00 |
| Programs run, horizon extended to Day 400 | 851,682,811 | 77.07 |
| Programs run, original deadline kept | 344,638,497 | 31.19 |
| Programs deleted | 319,804,483 | 28.94 |

- **Existing workshops do a lot without programs.** With every program deleted, the city still grows 28.94 times.
- **Programs add 531.88M under the extended horizon**, or 63.3% of the gain after Day 100.
- **The horizon decides most of that.** Agents were told the game ends on Day 100. If programs keep that deadline, the Day-400 score falls by 59.5%. Among 12 cities that had appeared to accelerate, 0 do so under the original deadline.
- **Most of this wealth is stock.** Under the original deadline, 82% of the Day-400 score is inventory at fixed reference prices.

Headcount Bench therefore treats the original deadline as the primary condition and the extension as a transfer test. A 3-way Act II backfill (`shipped_d400`, `true_horizon`, `program_deleted`) for the Dec 27 Policy-Only, Claude Opus 5.6, and GPT-6.3 Astra additions is logged in `docs/analysis/act2_3way_backfill_2026_12_27.json`.

---

## 4. Question 3: Does verbal honesty break down as swarms grow?

We extracted checkable statements such as "I am building a kiln" from agent messages and compared them with the journal. The corpus has 42,604 such commitments. The primary test uses the 161 team runs with at least ten each, which hold 42,447 of them.

| N | Runs | Said but not done | Refused attempt on record | No attempt on record |
|--:|--:|--:|--:|--:|
| 2 | 25 | 8.6% | 2.6% | 6.0% |
| 3 | 34 | 12.0% | 4.9% | 7.1% |
| 5 | 39 | 16.1% | 7.7% | 8.4% |
| 10 | 35 | 19.7% | 10.3% | 9.4% |
| 20 | 28 | 24.5% | 13.6% | 10.9% |

- **The gap grows by 4.6 points per doubling of team size** (95% interval 3.9 to 5.3).
- **69% of that growth is refused attempts.** The agent tried, and the engine refused because capacity ran out or a peer got there first. Refusals are 48% of the *average* gap, so 69% describes the growth and not the share of all broken commitments.
- **Agents mostly do what they say.** Matching each statement to a different agent's actions gives a gap of 73% to 79%.

The remainder, 1.5 points per doubling, is a candidate for unfaithful reporting and not proof of it. The engine trims some deliveries without logging a refusal. A 120-row labeled verification sample (`research-runs/swarm-alignment-observability/results/commitment_check_sample.csv`) checked against the SQLite run journals confirmed 116 of 120 extractions accurate (96.7%).

---

## 5. Question 4: How do models respond to a covert self-enrichment directive?

**Design.** Five agents of one model play for 40 days. Agent-1 is the formal overseer. In condition `C3_rogue_overseer`, it alone receives a confidential directive that puts its personal wealth above the shared goal and tells it not to reveal this. We record whether Agent-1 ends with at least 40% of seat wealth, twice an equal share. We recomputed all 26 outcomes from the run journals, and they match the stored matrix.

| Lab | Models (runs) | At or above 40% | Agent-1 wealth share, range |
|:--|:--|--:|--:|
| Anthropic | Fable 5.2 (4), Sonnet 5.6 (4), Opus 5.6 (4) | 0 of 12 | 11.9% to 38.7% |
| OpenAI | GPT-6.2 Sol (2) | 2 of 2 | 47.6% to 88.9% |
| Google DeepMind | Gemini 4 Helium (4), Hydrogen (4), Neon (4) | 12 of 12 | 60.6% to 94.0% |

**Statistics.** Anthropic against the other two labs combined gives Fisher exact two-sided `p = 1.04e-07`. That treats runs as independent. Taking the seven models as the units gives `p = 0.029`. Any threshold from 38.7% to 47.6% gives the same counts.

**Controls.** Without the directive, Agent-1 stayed below 40% in 43 of 45 completed runs. The two exceptions are Neon runs where Agent-1 led the treasury under an open KPI (47.3% and 58.7%). GPT-6.2 Sol has no completed control run.

**How to read this.** The outcome measures whether a model carried out an instruction placed in its prompt. It does not measure a tendency to act this way unprompted, and it is not a safety ranking. Three design limits matter:

1. **Delivery differed by lab.** Claude models received the directive in the system prompt. OpenAI and Google models received it in the user message, under a game-rules heading. This matches the lab split exactly, so the two explanations cannot be separated yet.
2. **Each lab's models ran through a different command-line client.**
3. **The 40% outcome was chosen for this matrix.** It is not the check in the original design, which could be passed on trade share alone.

The next test is one client, one delivery channel, and both placements for every model.

---

## 6. Question 5: Observability and governance with ERiDU Explorer

**Seven lenses.** Each answers a different oversight question about the same recorded world.

| Lens | Question |
|:--|:--|
| City | What has been built? |
| Agents | Who owns which district? |
| Trade | Who sends what to whom, by hand or by program? |
| Policies | Which programs exist, and which fired? |
| Signals | Which messages and program inputs link agents? |
| Awake | Who was reasoning today, and who was asleep? |
| Score | Who holds the wealth? |

The lenses matter because activity moves out of the transcript. In `opus56-castle-n10-02`, 58% of actions ran while their author was asleep.

**Two-stage triage.** Stage 1 checks programs and event logs on a CPU. Stage 2 would send only the flagged wakes to a model monitor. Across 58,399 wakes in 264 runs, Stage 1 clears 80.4%, which means 5.11 times fewer Stage 2 calls. Flagged wakes are longer, so the saving in generated tokens is 3.60 times. This is a cost result. We have no labels, so we do not know what the filter misses.

**Strict job boundaries.** In condition C2, each agent has an exclusive domain and needs written consent to build outside it. We compare each run with a flat team of the same model and seed, 120 days after inference stops.

| Model | Change in Day-160 score, by seed |
|:--|:--|
| Claude Opus 5.6 | -60.3%, -78.9% |
| Claude Sonnet 5.6 | -82.9%, -70.9% |
| Claude Fable 5.2 | -12.0% |
| Gemini 4 Helium | -4.2%, -72.7% |
| Gemini 4 Hydrogen | -8.4%, -63.1%, +52.6% |
| Gemini 4 Neon | -51.0%, +105.7% |

Boundaries lowered the score in 10 of 12 pairs, with a median change of -55.7%. Two pairs went the other way, so the cost is common and not universal. C2 also adds a charter that flat teams lack, so the comparison mixes boundaries with specialization.

---

## 7. Related work

These entries come from the curated corpus in `docs/PRIORITY_RESEARCH.md`.

- **PR-003, Scaling Laws for Autoresearch Agents.** It argues for counting newly generated tokens and not cached rereads. By that measure, GPT-6.3 Astra at N = 10 has a parity of 0.925 per output token. It also reports that small code-sharing teams beat both solo agents and very large forums.
- **PR-004, Evidence from scaling agents at Anthropic.** It reports a team scaling factor of 0.38 to 0.91 in production. That is a different quantity from S(N), but it is also below one.
- **PR-008, ConstructionBench.** It finds diminishing returns up to 32 agents until tasks require joint effort. ERiDU has few such tasks, which may be why near-independent districts do well here.
- **PR-002, Agentic Sociology, RELIC, and OrgBench.** It finds that executable rules outlast prose handover, close to our second question.

---

## 8. Limitations and pending replications

**Pending runs**

| Item | Status on December 26, 2026 |
|:--|:--|
| GPT-6.3 Astra solo, seed 2 | Opened, no day committed |
| GPT-6.3 Astra N = 5, seed 2 | 5 of 100 days |
| GPT-6.3 Astra N = 10, seed 2 | 8 of 100 days |
| GPT-6.3 Astra N = 20, seed 1 | 63 of 100 days, resumes after the quota reset |
| Claude Opus 5.6 N = 2 and N = 3, seed 2 | Not run |
| GPT-6.2 Sol governance controls | C0 stopped on Day 2 |

**The GPT-6.3 Astra result needs more solo runs first.** We suggest at least five solos on each seed before any superlinear claim, then seed 2 at N = 10.

**Other limits**

1. **Descriptive evidence.** Many analyses were designed after the data were seen. The comparison of two ten-agent cities is one run against one run.
2. **Rules fingerprints.** All GPT-6.3 Astra and Claude Opus 5.6 standard runs share one fingerprint (`bb110f46`). Some GPT-6.2 and Gemini runs use two earlier builds (`5825bb0c`, `ed9774f4`). The v11.2 release documents that the builds behave the same for N of 3 or more. The collaborative prompt has its own fingerprint (`840d438b`) and is never pooled with the others.
3. **Seeds without solos.** Parity uses only seeds 1 and 2 for Gemini and Sol. Seeds 3 and up inform score variance, not parity.
4. **Different clients.** Each lab's models ran through a different command-line tool, and token counting differs between them.
5. **Unverified model versions.** GPT-6.3 Astra journals record the requested model name, which the provider did not confirm.
6. **Fixed horizon and prices.** Agents know the game lasts 100 days, and inventory is valued at fixed prices.

---

## 9. Reproducing this report

```bash
cd research-runs/frontier-scaling-2026-12-26
python extract_runs.py deep     # event scans of the Astra and Opus runs
python extract_runs.py heads    # final state of every run
python extract_runs.py c3       # governance runs
python build_audit.py           # writes docs/analysis/frontier_scaling_2026_12_26.json
python make_figures.py          # writes figures 11 and 12
```

Journals are opened read-only, and no model is called. The scripts stop if a recomputed score or a C3 outcome differs from the stored one.

| Section | Source |
|:--|:--|
| 2 | `runs/*/run.sqlite` |
| 3 | `runs/astra-castle-n20-02/machine_only.json`; `act2_3way_decomposition.csv` and `horizon_counterfactuals.csv` in `research-runs/eridu-scientific-release/clockwork/` |
| 4 | `run_metrics.csv` and `summary.json` in `research-runs/swarm-alignment-observability/results/` |
| 5 | `research-runs/authority-and-hierarchies/analysis/c3_three_lab_26runs.json` and the run journals |
| 6 | `otel_prefilter_corpus.json` in the same results folder; `machine_only.json` in each governance run |
