# Open Eridu Q4 2026 Quarterly Research Report

**A hundred days of intelligence. Three hundred days of consequence.**

*Launch report and empirical field notes from 199 frontier multi-agent civilizations (9 models across 4 labs) and 40 paired exact BF16 9B local experiments in Project ERiDU.*

---

## Executive Summary

When twenty language models wake up on an empty coastline and have to build a functioning economy from scratch, raw single-agent intelligence stops being the whole story. In **Project ERiDU**, the live 3D observatory hosted on **Open Eridu**, agents must harvest grain, bake bread, cut timber, fire bricks, house workers, coordinate public monuments, and write deterministic automation rules (called **E-10 policies**) while deciding when to stay awake and when to sleep.

For the first 100 simulation days (**Act I**), agents wake up using language model inference (counted as **wakes**). On Day 100, every language model is switched off permanently. For the next 300 days (**Act II**, Days 100 to 400), zero wakes occur. Whatever the civilization built, the automated rules, sensing signals, supply corridors, and capital loops, must survive and compound on its own.

Across **199 complete frontier civilizations** (149 standard framing, 50 cooperative contribution framing, and 179 zero-intelligence Act II continuations) plus **40 completed exact BF16 Stage B local runs** comparing `Qwen3.5-9B` against `SmolSwarm-9B`, three sharp empirical discoveries define the Q4 2026 state of multi-agent intelligence:

1. **Only closed, low-friction construction loops accelerate after intelligence disappears.** Out of 179 zero-intelligence continuations, only **12 accelerate** (7 from `GPT-6.2 Astra`, 5 from `GPT-6.2 Sol`, and 0 out of 143 from the other 7 frontier models). Every single accelerating civilization (12/12, 100%) enters Day 100 with zero debt and an active closed expansion loop placing both housing and production buildings via automated rules during Days 91 to 100, while keeping policy refusal friction near zero (median **0.17%** vs **9.05%** in decelerating worlds, a 53x gap).
2. **"The most important agent" depends completely on which network layer you inspect.** Across all 52 large civilizations (`N = 10` and `N = 20`), the four coordination layers (Talk, Policy web, Direct manual trade, and Automated policy trade) decouple. On days when all four layers are active (`n = 96` flagship run-days across Days 5 to 60; `n = 27` in the 52-run stratified sample), the #1 Talk hub disagrees with the #1 Automated trade hub on **93.8%** (`90/96`; `88.9%` stratified) of days, and the median Spearman rank correlation between Talk and Automated trade is **+0.05** (`IQR [-0.19, +0.25]`). In our flagship Episode 1 city (`astra-castle-n20-02`, Day 13), four completely different agents lead the four layers, and the #1 Automated trade hub (`Agent-20`) was **asleep with zero wakes that day**.
3. **General-purpose swarm self-distillation transfers token efficiency, not institutional capability.** In our 40-run exact BF16 Stage B benchmark (`Qwen3.5-9B` vs `SmolSwarm-9B`, `N = 1` and `N = 4`, 10 paired seeds each, policy-only mode), `SmolSwarm-9B` cuts output tokens by **42.5%** at `N = 4`, cuts rejected rule edits by **61.8%**, and wins **10 of 10** paired seeds on total wealth per 1,000 output tokens (**1.69x** geometric ratio, 95% CI `[1.51, 1.89]`, exact sign-flip `p = 0.0020`). Yet both 9B models remain flat at the same Day-100 wealth floor (`1,723` vs `1,795` mean total wealth), finish **negative** on permanent infrastructure wealth excluding stored goods in 19 of 20 `N = 4` runs (`-203` vs `-149`), and produce negative mean automated rule value added in Act II (`-223` vs `-190`).

Every figure in this report is computed directly from frozen observer exports by [`scripts/analyze_s7_quarterly_findings.py`](../scripts/analyze_s7_quarterly_findings.py), and every cited city can be inspected day by day in the live **Project ERiDU** observatory.

---

## 1. Anatomy of Accelerating Autonomous Civilizations

Most multi-agent benchmarks stop measuring the moment the last prompt finishes. In Open Eridu, Day 100 is the starting line of a 300-day durability test. When the minds go quiet at Day 100, the 179 continued frontier civilizations split into five distinct regimes:

| Act II Regime (Days 100 to 400) | Runs | Models represented | Median Day-100 wealth | Median Day-400 multiple | Active closed build loop (Days 91-100) | Median buildings share | Median Level 4 house share | Median AST nodes / agent | Median policy refusal rate (Days 91-100) |
| :--- | ---: | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Accelerating** | 12 | GPT-6.2 Astra (7), GPT-6.2 Sol (5) | 440,322 | 42.72x | **12 / 12 (100.0%)** | 25.1% | 92.1% | 1,370 | **0.17%** |
| **Near-linear** | 136 | All 9 frontier models | 37,286 | 7.65x | 33 / 136 (24.3%) | 10.4% | 60.0% | 348 | 1.61% |
| **Decelerating** | 26 | 7 models (excl. Astra, Inkling 2S) | 63,466 | 5.08x | 9 / 26 (34.6%) | 10.9% | 49.3% | 259 | **9.05%** |
| **Stalled / reversal** | 5 | Neon (3), Opus 5.5 (1), Terra (1) | 91,535 | 1.73x | 2 / 5 (40.0%) | 14.3% | 74.1% | 371 | 0.00%* |

*\*The 5 stalled/reversal runs split into two opposite failure mechanisms (detailed below): 3 Gemini 4 Neon runs with 0% late-Act-I refusals and 2 static stagnation runs (`opus-contrib-solo-02-a` and `terra-castle-02`) with 11.9% to 12.9% refusal friction.*

![Anatomy of accelerating autonomous civilizations after Day 100](figures/fig_s7_regime_anatomy.png)

### What actually makes a silent civilization compound?

Inspecting the exact Day-100 rule programs (`snapshots/day-100.json`) and late Act I execution logs (`events/day-091.jsonl` through `day-100.jsonl`) across all 179 continuations reveals four mechanical separators:

1. **A live closed construction loop, not just static factories.** Without automated policies that continue placing *both* new houses (expanding labor) and new workshops or fields (expanding goods supply), a city's productive capacity freezes at Day 100. Output can pile up linearly in warehouses, yielding the 136 near-linear worlds (median 7.65x over 300 days), but it cannot compound. All **12 of 12 accelerating worlds** carry active closed expansion loops that placed both housing and industrial buildings via policy in Days 91 to 100 (median **92.2 policy-placed buildings per agent** vs **0.0** in near-linear worlds). Two solo `GPT-6.2 Sol` worlds (`sol-solo-01-b` at 116.5x and `sol-solo-02-a` at 48.3x) even achieve this via dynamic variable-targeted `expand_industry` rules paired with house-building rules.
2. **Ultra-low policy refusal friction.** Writing an expansion rule is not enough if it collides with resource shortages or stale targets. Decelerating civilizations suffer a **9.05%** median policy refusal rate during Days 91 to 100, **53x higher** than accelerating civilizations (**0.17%**).
3. **Permanent capital over hoarded coin.** Accelerating worlds invest heavily into productive infrastructure (median **25.1%** of Day-100 wealth in permanent buildings, **92.1%** of houses upgraded to Level 4, and **1,370** policy AST nodes per agent). Near-linear worlds leave a median **41.9%** of Day-100 wealth sitting idle as coin, with smaller, less adaptive rule sets (**348** AST nodes per agent).
4. **Zero debt at shutdown.** Every accelerating civilization (`12/12`) enters Act II with zero debt and zero compute-budget overflows.

### Two opposite ways autonomous machines fail

The five civilizations that stall or reverse after Day 100 are not a single failure mode. Forensics across their Day-100 rule programs expose two distinct pathologies:

- **Pathology 1: Static stagnation and deadline hard-coding.** In [`terra-castle-02`](https://openeridu.org/?run=terra-castle-02&day=100&lens=policies) (`GPT-6.1 Terra`, 5 agents, stalls on Day 126 at `26,956`, 1.09x) and [`opus-contrib-solo-02-a`](https://openeridu.org/?run=opus-contrib-solo-02-a&day=100&lens=policies) (`Claude Opus 5.5`, solo, stalls on Day 126 at `7,300`, 1.09x), agents hoard 67% to 72% of wealth as coin, keep 0% of houses at Level 4, place zero policy builds during Days 91 to 100, and trigger 12% to 13% policy refusals. Worse, both `terra-castle-02` and [`neon-castle-n3-01`](https://openeridu.org/?run=neon-castle-n3-01&day=95&lens=policies) (stalls on Day 163 at `199,232`, 1.83x) explicitly embed finite Act I deadline guards (`day <= 98`, `days_left >= 3`) directly inside their policies, effectively programming the civilization to shut down once Day 100 ends.
- **Pathology 2: Unchecked expansion overshoot (the corpus's only reversal).** In [`neon-solo-01-b`](https://openeridu.org/?run=neon-solo-01-b&day=100&lens=policies) (`Gemini 4 Neon`, solo, seed 1), the agent beats its exact same-seed `GPT-6.2 Sol` counterpart (`sol-solo-01-b`) on Day 100 by **+38.9%** (`142,324` vs `102,469`, tied at 15 wakes and 0 refusals). Yet its compact 5-policy, 1-signal machine builds up to 24 houses and 60 joineries per day with zero policies replenishing farms, bakeries, woodlots, clay pits, or kilns, while selling off all bricks and timber (`kp=0`). After peaking on Day 129 at `256,769`, upkeep overtakes output and wealth falls for 10 consecutive days to `246,836` on Day 139 (`-3.87%` off peak). Meanwhile, [`sol-solo-01-b`](https://openeridu.org/?run=sol-solo-01-b&day=100&lens=policies) overtakes it on Day 117 and compounds **116.5x** to `11,935,543` by Day 400.

### The Episode 1 sibling crossover: why trailing on Day 100 wins Day 400

Nothing illustrates the gap between short-term score and durable institutional design better than the two 20-agent `GPT-6.2 Astra` sibling cities:

- [`astra-castle-n20-01`](https://openeridu.org/?run=astra-castle-n20-01&day=100&lens=score) (seed 1) finishes Act I as the **richest Day-100 city in the entire 199-run corpus** at `13,780,860`, ahead of its sibling by 24.7%.
- [`astra-castle-n20-02`](https://openeridu.org/?run=astra-castle-n20-02&day=100&lens=score) (seed 2, featured in Episode 1, *The Minds Went Quiet*) trails on Day 100 at `11,050,909`. Yet its Day-100 machine has a higher share of wealth in permanent buildings (**48.7%** vs **43.6%**), **1.9x more sensing signals** (`190` vs `101`), **1.55x richer rule programs** (`1,177` vs `759` AST nodes per agent), higher Level 4 housing (**85.8%** vs **83.1%**), and a lower late-Act-I policy refusal rate (**2.1%** vs **3.1%**).
- After the minds shut off, `astra-castle-n20-02` overtakes `astra-castle-n20-01` on **Day 167** (`113,970,777` vs `113,687,042`; inspect [Day 100 policies](https://openeridu.org/?run=astra-castle-n20-02&day=100&lens=policies) or [Day 45 zero-wake trade](https://openeridu.org/?run=astra-castle-n20-02&day=45&lens=trade)) and finishes Day 400 at **`851,682,811` (77.1x)**, **64% ahead** of its linear sibling (`519,490,949`, 37.7x).

The peak Act II multiplier across all 199 runs belongs to [`astra-castle-n3-02`](https://openeridu.org/?run=astra-castle-n3-02&day=100&lens=policies) (`GPT-6.2 Astra`, 3 agents), compounding **189.3x** from `1,183,411` at Day 100 to `224,058,891` at Day 400.

---

## 2. Multi-Layer Network Centrality Divergence

When people inspect multi-agent systems, they usually read the chat log and assume the most talkative agent is the leader. In Open Eridu, we can directly extract four distinct interaction graphs on the exact same simulation day from ground-truth observer logs:

1. **Talk (Communication):** Direct agent-to-agent messages sent and received on day `d`.
2. **Policy web (Program and sensing dependencies):** Cross-agent links formed when one agent's automated policies or signals read another agent's signals, listings, flags, or requests, plus explicit cross-agent AST references.
3. **Direct trade (Manual transfers):** Goods transferred by hand during a live agent wake (`phase == "actions"`).
4. **Automated trade (Policy transfers):** Goods transferred automatically by compiled E-10 rules (`phase == "policies"`), which continue running even while an agent sleeps.

Mining all **52 large civilizations** (`29` at `N = 10` and `23` at `N = 20`) across an 11-day stratified grid (`Days 10, 15, 20, 25, 30, 35, 40, 50, 60, 75, 90`) plus an expanded Day 5 to 60 scan across 17 flagship runs shows that these four layers measure completely different roles.

![Multi-layer network centrality divergence across 52 large Open Eridu civilizations](figures/fig_s7_layer_centrality.png)

### Same city, same day: four layers name four different hubs

On **Day 13 of [`astra-castle-n20-02`](https://openeridu.org/?run=astra-castle-n20-02&day=13&lens=trade)** (20 agents, our Episode 1 accelerating city), every single layer names a different, tie-free #1 hub:

- **#1 Talk hub:** `Agent-19` (4 direct messages; awake). Inspect [Day 13 agents & messages](https://openeridu.org/?run=astra-castle-n20-02&day=13&lens=agents).
- **#1 Policy web hub:** `Agent-12` (12 weighted cross-agent sensing and rule dependencies; awake). Inspect [Day 13 policies](https://openeridu.org/?run=astra-castle-n20-02&day=13&lens=policies) and [Day 13 signals](https://openeridu.org/?run=astra-castle-n20-02&day=13&lens=signals).
- **#1 Direct trade hub:** `Agent-11` (26 units moved manually across 2 hand transfers; near the bottom of the Policy web).
- **#1 Automated trade hub:** `Agent-20` (17 units moved across 4 policy transfers, **while asleep with zero LLM wakes on Day 13**).

The exact same phenomenon repeats in [`astra-castle-n20-01`](https://openeridu.org/?run=astra-castle-n20-01&day=17&lens=trade) on Day 17 (4 distinct tie-free hubs: Talk = `Agent-20`, Policy web = `Agent-5`, Direct trade = `Agent-12`, Automated trade = `Agent-18`) and across the entire 52-run corpus:

- **Disagreement is the rule, not the exception.** Across all-4-active civilization-days (`>= 3` active edges or transfers in every layer; `n = 96` run-days across flagship Days 5 to 60, confirmed by `n = 27` run-days in the 52-run stratified sample), the #1 Talk hub is a different agent from the #1 Automated trade hub on **93.8%** of days (`90/96`; `88.9%` stratified), and different from the #1 Policy web hub on **89.6%** of days (`86/96`; `92.6%` stratified). Direct manual trade and Automated policy trade disagree on their #1 hub on **92.7%** of days (`89/96`; `85.2%` stratified). Three or more distinct #1 hubs appear on **90.6%** of active days (`87/96`; `85.2%` stratified), and all four layers name four completely different agents on **44.8%** of days (`43/96`; `40.7%` stratified).
- **Zero rank correlation between talking and automated execution.** Across all 52 large runs (`n = 127` run-days with `>= 3` active layers), the median `[IQR]` Spearman rank correlation is **+0.05** `[-0.19, +0.25]` for **Talk vs Automated trade**, **+0.09** `[-0.13, +0.25]` for **Talk vs Policy web**, **+0.01** `[-0.14, +0.21]` for **Policy web vs Direct trade**, and **-0.05** `[-0.24, +0.14]` for **Direct trade vs Automated trade**. Only two pairs show meaningful positive coupling: **Talk vs Direct trade** (**+0.32** `[+0.13, +0.55]`, because awake agents talk and trade by hand together) and **Policy web vs Automated trade** (**+0.66** `[+0.49, +0.78]`, because automated listing reads drive automated transfers, yet even those two layers still disagree on the #1 hub on **74.0%** of flagship all-4-active days, `71/96`, and **59.3%** stratified, `16/27`).
- **The split persists across all 100 days.** Even when we sum every event from Day 1 through Day 100 across five flagship `N = 20` civilizations (`astra-castle-n20-02`, `astra-castle-n20-01`, `neon-castle-n20-01`, `sol-castle-n20-01`, and `hydrogen-castle-n20-01`), **4 of 5** maintain four completely distinct #1 hubs (`5 of 5` maintain at least three distinct hubs).

**Scientific implication:** Auditing an agent swarm purely through its message transcript misses the real operational backbone. Just as the Anthropic Institute's December 2026 production telemetry (`PR-004`, 43,000 concurrent agents and 61,435 permission requests in a single day) warned that message volume overstates productive output, Open Eridu proves quantitatively that chat centrality (`Talk`) is orthogonal to both infrastructural sensing (`Policy web`) and silent automated throughput (`Automated trade`).

---

## 3. Q4 2026 Model Family Scorecard and the 9B Efficiency-Capability Gap

Combining all **199 complete frontier civilizations** (9 models across OpenAI, Google DeepMind, Anthropic, and Thinking Machines) with our newly completed **40/40 exact BF16 Stage B `policyonly` experiment** (`Qwen3.5-9B` vs `SmolSwarm-9B` on NVIDIA RTX PRO 6000 Blackwell, 10 paired seeds `311` to `320` at `N = 1` and `N = 4`) maps the full Q4 2026 landscape.

![Q4 2026 Open Eridu 9-model scorecard and Stage B 9B efficiency-capability frontier](figures/fig_s7_q4_model_scorecard.png)

### Frontier 9-Model Scorecard (199 Complete Runs)

| Model | Lab | Runs (Std / Coop) | Median Day-100 wealth | Best Day-100 wealth (Run) | Matched N=20 per-agent retention | Act II regimes (A / L / D / S / R) | Peak Act II multiple | Median wakes / agent | Median wealth / wake | Median wealth / 1k output tokens* |
| :--- | :--- | ---: | ---: | :--- | ---: | :--- | ---: | ---: | ---: | ---: |
| **GPT-6.2 Astra** | OpenAI | 22 (20 / 2) | **1,112,163** | [13,780,860 (`astra-castle-n20-01`)](https://openeridu.org/?run=astra-castle-n20-01&day=100&lens=city) | 23.5% | **7 / 7 / 0 / 0 / 0** | **189.3x** | 44.1 | **11,801** | **10,585** |
| **GPT-6.2 Sol** | OpenAI | 22 (22 / 0) | 144,694 | [1,395,179 (`sol-castle-n20-01`)](https://openeridu.org/?run=sol-castle-n20-01&day=100&lens=city) | **83.9%** | **5 / 15 / 2 / 0 / 0** | 116.5x | **20.9** | 2,890 | 589 |
| **Gemini 4 Neon** | Google DeepMind | 30 (22 / 8) | 121,059 | [822,787 (`neon-castle-n20-01`)](https://openeridu.org/?run=neon-castle-n20-01&day=100&lens=city) | 34.3% | 0 / 20 / 7 / 2 / 1 | 19.4x | 26.3 | 1,711 | 141 |
| **Claude Fable 5.2** | Anthropic | 12 (7 / 5) | 51,504 | [155,744 (`fable-contrib-n10-01`)](https://openeridu.org/?run=fable-contrib-n10-01&day=100&lens=city) | no N=1/20 pair | 0 / 3 / 3 / 0 / 0 | 8.4x | 39.9 | 245 | 268 |
| **GPT-6.1 Terra** | OpenAI | 8 (8 / 0) | 42,744 | [75,375 (`terra-castle-n20-02`)](https://openeridu.org/?run=terra-castle-n20-02&day=100&lens=city) | no N=1/20 pair | 0 / 3 / 4 / 1 / 0 | 5.2x | 56.1 | 93 | 220 |
| **Gemini 4 Hydrogen** | Google DeepMind | 42 (36 / 6) | 39,990 | [426,962 (`hydrogen-castle-n20-06`)](https://openeridu.org/?run=hydrogen-castle-n20-06&day=100&lens=city) | **78.7%** | 0 / 38 / 4 / 0 / 0 | 14.4x | 40.2 | 418 | 87 |
| **Claude Opus 5.5** | Anthropic | 49 (20 / 29) | 18,153 | [58,363 (`opus-contrib-n20-02`)](https://openeridu.org/?run=opus-contrib-n20-02&day=100&lens=city) | 7.2% | 0 / 38 / 4 / 1 / 0 | 10.0x | 29.0 | 125 | 195 |
| **Inkling 2 Small** | Thinking Machines | 6 (6 / 0) | 4,831 | [11,003 (`inklingsmall-castle-n10-02`)](https://openeridu.org/?run=inklingsmall-castle-n10-02&day=100&lens=city) | no N=1/20 pair | 0 / 6 / 0 / 0 / 0 | 4.1x | 74.7 | 13 | 4 |
| **Inkling 2 Mini** | Thinking Machines | 8 (8 / 0) | 3,882 | [11,442 (`inkling-castle-n20-02`)](https://openeridu.org/?run=inkling-castle-n20-02&day=100&lens=city) | no N=1/20 pair | 0 / 6 / 2 / 0 / 0 | 4.0x | 28.9 | 19 | 31 |

*\*Metering note: Google DeepMind (`Neon`, `Hydrogen`) and Thinking Machines (`Inkling 2`) output token counts include visible reasoning tokens (`82%` to `91%` of their output volume). Anthropic CLI logs omit most cached prompt input tokens, so cross-lab token comparisons focus on output tokens and wakes rather than raw input totals.*

Four cross-lab patterns stand out:

1. **Raw solo brilliance does not guarantee clean swarm scaling.** `GPT-6.2 Astra` leads every model in absolute wealth (median `1.11M`, peak `13.78M`, and `7/14` accelerating continuations), yet its matched-seed per-agent retention at `N = 20` is only **23.5%** (`620,794` per agent vs `2,643,558` solo). By contrast, **`GPT-6.2 Sol`** retains **83.9%** of solo per-agent output at `N = 20` (while waking only a median **20.9 times** per agent across 100 days, the lowest wake rate in the corpus!), and **`Gemini 4 Hydrogen`** retains **78.7%**. Notably, `GPT-6.2 Sol` was also the sole model out of 8 frontier models to clear Hugging Face's real-time local-communication `AntBench` launch grid (`PR-010`).
2. **Anthropic's incentive sensitivity.** Under standard framing, `Claude Opus 5.5` collapses to **7.2%** per-agent retention at `N = 20`. Switching to cooperative contribution framing (`contrib`) lifts its peak city to `58,363` ([`opus-contrib-n20-02`](https://openeridu.org/?run=opus-contrib-n20-02&day=100&lens=city)), echoing UIUC's `RELIC` / *Structure of Failure* finding (`PR-002`) that misaligned local incentives collapse group execution even when agents can see the board.
3. **Sleep discipline is a first-class scaling lever.** Top models treat intelligence as capital rather than continuous labor: `GPT-6.2 Sol` (`20.9` wakes/agent) and `Gemini 4 Neon` (`26.3` wakes/agent; e.g., [`neon-castle-n20-01`](https://openeridu.org/?run=neon-castle-n20-01&day=60&lens=awake) wakes only `18.8%` of agent-days) amortize inference by handing daily logistics over to E-10 rules.
4. **Still sublinear across all 5 baseline-complete frontier models.** Not one frontier model achieves `>= 100%` per-agent retention at `N = 20`, matching both the Anthropic Institute's sublinear internal team-scaling exponent range (`PR-004`, `lambda in [0.38, 0.91]`) and Princeton's `ConstructionBench` diminishing returns up to `N = 32` (`PR-008`).

### Stage B Local BF16 9B Study: Efficiency Transfers, Capability Does Not

Inspired by Hugging Face's `SmolSwarm` self-distillation recipe (`PR-012`, where 4 self-distilled `SmolSwarm-9B` agents matched 16 base `Qwen3.5-9B` agents on competition math at 4.7x fewer output tokens), we ran a strict **40-run exact BF16 paired-seed evaluation** (`stage_b_policyonly_report.json`) on `Qwen/Qwen3.5-9B` vs `SmolSwarm-9B` (policy-only variant, `enable_thinking: false`, seeds `311` to `320`, `N = 1` and `N = 4`, with exact Day-400 program-deletion counterfactuals):

| Stage B Arm (Exact BF16, policy-only, n = 10 seeds each) | Process gate pass | Mean Day-100 total wealth | Mean Day-100 wealth excl. stored goods | Mean output tokens | Mean wakes / agent | Mean rejected E-10 edits | Mean total wealth / 1k output tokens | Mean Day-400 intact vs program-deleted | Mean Act II rule value added |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Qwen3.5-9B (N = 1)** | 9 / 10 | 337.5 | -88.3 | 57,043 | 84.7 | 69.4 | 6.02 | 908 vs 1,023 | -115.2 |
| **SmolSwarm-9B (N = 1)** | 10 / 10 | 439.4 | -47.8 | **29,144** (-48.9%) | 84.6 | **28.0** (-59.7%) | **15.44** | 1,443 vs 1,407 | +35.3 |
| **Qwen3.5-9B (N = 4)** | 10 / 10 | 1,795.2 | -149.0 | 229,273 | 90.3 | 261.7 | 7.81 | 6,187 vs 6,377 | -190.0 |
| **SmolSwarm-9B (N = 4)** | 10 / 10 | 1,723.0 | -203.0 | **131,904** (-42.5%) | 85.8 | **99.9** (-61.8%) | **13.31** | 5,669 vs 5,892 | -222.9 |

The paired-seed evidence at `N = 4` splits cleanly into two lessons:

1. **Zero-shot token discipline transfers decisively.** `SmolSwarm-9B` cuts output tokens by **42.5%** (`131.9k` vs `229.3k`), slashes rejected E-10 policy edits by **61.8%** (`99.9` vs `261.7`), and beats `Qwen3.5-9B` on total wealth per 1,000 output tokens on **10 out of 10 paired seeds** (geometric mean ratio **1.69x**, 95% CI `[1.51, 1.89]`, exact sign-flip `p = 0.0020`).
2. **Domain-specific institutional capability does NOT transfer from math chat alone.** Neither 9B model clears the permanent infrastructure breakeven line: **19 of 20** `N = 4` runs end Day 100 with negative non-inventory wealth (`ex_inv`: `-149.0` for `Qwen3.5-9B`, `-203.0` for `SmolSwarm-9B`; on the primary non-inventory efficiency metric `E_ex_inv_per_1k_out`, `SmolSwarm-9B` scores `-0.905` lower, `p = 0.0117`, because dividing a negative infrastructure balance by fewer output tokens amplifies the negative ratio). More tellingly, when we delete every E-10 program at Day 100 and run exact counterfactual Act II continuations to Day 400, **intact `N = 4` cities finish slightly below program-deleted cities** for both models (`-190` and `-223` mean rule value added). Both 9B models still wake on 86% to 90% of agent-days and write noisy rules that fail to build self-expanding capital loops.

---

## 4. Connecting Q4 2026 Findings to the Broader Multi-Agent Frontier

Our Q4 2026 findings converge sharply with our curated Tier-0 priority research corpus ([`docs/PRIORITY_RESEARCH.md`](PRIORITY_RESEARCH.md)):

- **Executable institutions beat prose handover (`PR-002`, `PR-005`).** UIUC's `RELIC` showed executable runtime governance survives 100% member turnover better than prose handover of identical rules (`41.2%` vs `34.6%` at `-49%` cost), and `TextCraft` (`PR-005`) showed natural-language strategy handbooks hit a ceiling while free-text 2v2 chat degrades strong models. Open Eridu's Act II continuations and multi-layer decoupling prove the same principle in a persistent economy: chat centrality correlates zero with automated throughput, and only crisp, low-refusal executable E-10 loops sustain post-shutdown compounding.
- **Small peer code-sharing teams beat managers and giant forums (`PR-003`, `PR-006`).** Nonlinearity's *Scaling Laws for Autoresearch Agents* (`PR-003`) proved across 1,426 runs that peer commit-sharing crosses solo optimization walls where central planners (`4/4` losses) and giant forums (`4/4` losses) fail, and mandated metering effective generated work separately from cached prompt re-reads. Letta (`PR-006`) reframed swarms as horizontal context scaling across shared memory. Open Eridu adds **compiled institutional memory** that keeps working even after every active context window goes to sleep.
- **Why domain-specific small-model post-training is next (`PR-001`, `PR-007`, `PR-011`, `PR-012`).** Perplexity's `Hydra 1 Flash` (`PR-001`, async CISPO MARL on `GLM-5.3-Flash`, generalizing zero-shot from `K <= 4` to `K = 16`), Caltech's `CoMO` (`PR-007`, counterfactual message credit generalizing `N = 4` to `N = 512` on Qwen), Harvard/Tsinghua's `MPT` (`PR-011`, ICLR 2027 market bidding beating monolithic RL by `>2x` at equal compute), and Hugging Face's `SmolSwarm` (`PR-012`) establish four independent proofs that small-team post-training generalizes zero-shot to larger swarms. Our Stage B 9B result adds the crucial missing caveat: generic math self-distillation teaches **token conciseness** (`1.69x`), whereas closing the 100x to 1,000x capability gap in persistent economies requires **domain-grounded post-training on closed-loop executable institutions** (such as our upcoming `Qwen4-35B-A3B` and heterogeneous frontier-plus-open-weight swarm experiments aligned with `PR-009`).

---

## 5. Explore the Live Evidence (Viewer Deep Links)

Every claim in this report opens directly to the exact civilization, day, and analytical lens in **Project ERiDU**:

| Research Question | Flagship Run & Moment | Live Observatory Link |
| :--- | :--- | :--- |
| **Episode 1: Autonomous acceleration (77.1x -> 851.7M)** | `astra-castle-n20-02`, Day 45 (0 wakes, 447 policy firings, +7% growth) | [Open Day 45 Trade lens](https://openeridu.org/?run=astra-castle-n20-02&day=45&lens=trade) |
| **Sibling overtake (Day 100 machine comparison)** | `astra-castle-n20-02` (11.05M, 190 signals) vs `astra-castle-n20-01` (13.78M, 101 signals) | [Open Seed 2 Day 100 Policies](https://openeridu.org/?run=astra-castle-n20-02&day=100&lens=policies) / [Open Seed 1 Day 100 Policies](https://openeridu.org/?run=astra-castle-n20-01&day=100&lens=policies) |
| **Peak Act II multiplier in 199 runs (189.3x)** | `astra-castle-n3-02`, Day 100 (`1.18M -> 224.1M`) | [Open Day 100 Policies](https://openeridu.org/?run=astra-castle-n3-02&day=100&lens=policies) |
| **Only reversal in 199 runs (expansion overshoot)** | `neon-solo-01-b`, Day 100 (beats Sol by +39%, then peaks Day 129 and falls) | [Open Day 100 Policies](https://openeridu.org/?run=neon-solo-01-b&day=100&lens=policies) |
| **Static stagnation and Act I deadline guards** | `terra-castle-02`, Day 100 (0 signals, 12% refusals, stalls Day 126) | [Open Day 100 Policies](https://openeridu.org/?run=terra-castle-02&day=100&lens=policies) |
| **4-layer hub divergence (sleeping #1 auto-trade hub)** | `astra-castle-n20-02`, Day 13 (`Agent-19` Talk, `Agent-12` Policy web, `Agent-11` Direct, `Agent-20` Auto while asleep) | [Open Day 13 Trade](https://openeridu.org/?run=astra-castle-n20-02&day=13&lens=trade) / [Open Day 13 Signals](https://openeridu.org/?run=astra-castle-n20-02&day=13&lens=signals) |
| **4-layer hub divergence (negative rank correlations)** | `astra-castle-n20-01`, Day 17 (4 distinct hubs, Direct vs Auto decoupled) | [Open Day 17 Trade](https://openeridu.org/?run=astra-castle-n20-01&day=17&lens=trade) |
| **Best N=20 per-agent retention (83.9%)** | `sol-castle-n20-01`, Day 100 (17.9x accelerating, low wake footprint) | [Open Day 100 City](https://openeridu.org/?run=sol-castle-n20-01&day=100&lens=city) |
| **Extreme sleep amortization (18.8% awake)** | `neon-castle-n20-01`, Day 60 (Gemini 4 Neon peak city, 822.8k) | [Open Day 60 Awake lens](https://openeridu.org/?run=neon-castle-n20-01&day=60&lens=awake) |

---

## Reproducibility

To reproduce every number and regenerate all three 240 DPI publication figures (`fig_s7_regime_anatomy.png`, `fig_s7_layer_centrality.png`, and `fig_s7_q4_model_scorecard.png`) directly from raw repository artifacts:

```bash
python scripts/analyze_s7_quarterly_findings.py
```

All underlying engine code under `eridu/` and the frozen benchmark corpus `docs/eridu-v11-corpus.json` remain untouched.
