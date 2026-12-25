# Communication Linguistics and Promise-Keeping Audit of Project ERiDU Civilizations

**Archive Scope:** `247` read-only `run.sqlite` journals across all `4` labs (`OpenAI, Google DeepMind, Anthropic, Thinking Machines`) and `11` models (`150` complete 100-day chat-enabled multi-agent runs, `1` policy-only run, `87` solo runs, `10` smoke/incomplete runs).
**Transcript Volume Analyzed:** `29,093` messages (`28,981` LLM-authored manual, `112` automated policy tags; `19,994` direct, `9,099` broadcast) and `22,210` persistent bulletin-board posts (reconstructed at **`100.0%`** exact seat parity against final SQLite state: `1,334 / 1,334` seats).

---

## Executive Summary

Auditing every board post and direct/broadcast message across the Project ERiDU archive exposes a sharp structural law of multi-agent economic communication: **high-compounding civilizations do not out-talk low-retention swarms.** Instead, they **front-load protocol design into Days 1 to 25**, **migrate shared state out of ephemeral chat onto persistent bulletin-board posts**, **go quiet while E-10 automation runs mid-game**, and **execute a far larger share of announced resource commitments through compiled policies**.

1. **Volume Decay and Stigmergic Shift:** Accelerating multi-agent compounders (`n = 9`, median `106,221` score/agent, `37.1x` Act II multiple) send `22.9` messages per agent over 100 days while publishing `19.6` persistent board posts per agent (board-post-to-chat ratio **`0.85x`**), front-loading **`62.6%`** of all chat into Days 1 to 25 (Q4/Q1 decay **`0.14x`**) and keeping Days 26 to 90 silent on **`90.4%`** of agent-days. By contrast, verbose low-retention swarms (`GPT-6.1 Terra` and `Inkling 2 Small`, `n = 14`, median `3,268` score/agent) emit **`65.8`** messages per agent with a board-post-to-chat ratio of only **`0.06x`** (`14x` lower than accelerating cities), still emitting `0.40x` of Q1 volume in Days 76 to 100.
2. **Silence Without Automation Is an Opposite Failure Pole:** `Inkling 2 Mini` (`n = 8`, median `542` score/agent) sends only `1.50` messages and `0.50` board posts per agent across 100 days with only `0.9%` policy vocabulary. Silence compounds only when earned through executable E-10 automation.
3. **Commitment-to-Execution Alignment and Collision Refusals:** Across `18,212` precision-filtered same-day/next-day resource delivery commitments in natural-language messages, **`59.3%`** (`10,801 / 18,212`) match an exact target-verified transfer (`give` or `escrow_in`) in the SQLite `events` log within `[day, day + 1]`, and **`79.9%`** (`14,548`) match an outbound transfer including listing pickups (`take`) or cross-order redirects. Another **`5.3%`** (`967`) were genuinely attempted and refused by the engine (simultaneous delivery collisions or stock shortfalls), bringing verified execution-or-attempt alignment to **`85.2%`** (leaving `14.8%` unattempted cheap talk). Crucially, **`17.4%`** of kept promises overall (peaking at **`30.4%`** for `GPT-6.2 Sol` and **`24.6%`** for `GPT-6.2 Astra`) were executed automatically by E-10 policies rather than hand-carried replies.
4. **Cross-Archive Rank Predictors (`n = 147` complete 100d multi-agent runs):** The strongest positive linguistic predictors of `log10(Score/Agent)` are `posts_per_agent` (`rho = +0.546`), `board_post_to_msg_ratio` (`rho = +0.518`), `verb_prev_policy_automate_pct` (`rho = +0.402`), `frontload_d01_25_pct` (`rho = +0.381`); the strongest negative predictors are `verb_prev_warn_shortage_pct` (`rho = -0.482`), `commitment_strict_alignment_pct` (`rho = -0.453`), `q3_to_q1_ratio` (`rho = -0.401`).

---

## 1. Cross-Lab Communication Overview (All 4 Labs)

| Lab | Runs (100d Multi) | Messages (Manual / Policy) | Board Posts | Post/Msg Ratio | Msgs/Agent (100d Multi) | Q4/Q1 | Numeric / 100w | Strict Promise | Broad Promise | Exec or Attempt |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **OpenAI** | 56 (32) | 9,749 (9,637 / 112) | 4,385 | 0.45x | 36.36 | 0.28x | 6.13 | 56.6% (4007/7081) | 81.4% | 86.1% |
| **Google DeepMind** | 109 (62) | 10,938 (10,938 / 0) | 16,532 | 1.51x | 21.05 | 0.11x | 15.09 | 59.9% (3182/5312) | 78.8% | 84.1% |
| **Anthropic** | 66 (42) | 4,799 (4,799 / 0) | 865 | 0.18x | 13.56 | 0.25x | 9.12 | 63.6% (2908/4574) | 80.7% | 87.4% |
| **Thinking Machines** | 16 (14) | 3,607 (3,607 / 0) | 428 | 0.12x | 32.04 | 0.53x | 10.75 | 56.5% (704/1245) | 72.9% | 77.0% |

## 2. Per-Model Message and Board-Post Volume Decay (Days 1..100)

Evaluated over complete 100-day chat-enabled multi-agent civilizations (`N >= 2`, `days = 100`, excluding the 1 `policyonly` arm where chat is disabled by switch). Models are sorted by median Day-100 score per agent. Preview models with `n <= 2` complete multi-agent runs (`GPT-6.3 Astra`, `Gemini Helium`) are tagged `(preview)`.

| Model | Lab | 100d Multi Runs | Med Score/Ag | Msgs/Ag | D1-25/Ag | D26-50/Ag | D51-75/Ag | D76-100/Ag | Q3/Q1 | Q4/Q1 | D1-25 Share | D95-100 Burst | Med Day | D26-90 Silence | Posts/Ag | Post/Msg |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **GPT-6.3 Astra (preview)** | OpenAI | 1 | 7,009,452 | 151.30 | 52.10 | 42.50 | 24.50 | 32.20 | 0.47x | 0.62x | 34.4% | 6.2% | 41.0 | 15.5% | 57.50 | 0.38x |
| **GPT-6.2 Astra** | OpenAI | 11 | 654,898 | 27.85 | 17.33 | 6.74 | 1.76 | 2.02 | 0.10x | 0.12x | 62.2% | 3.2% | 19.0 | 87.4% | 20.28 | 0.67x |
| **GPT-6.2 Sol** | OpenAI | 12 | 63,768 | 18.74 | 9.81 | 3.72 | 2.21 | 3.00 | 0.23x | 0.31x | 52.3% | 5.4% | 24.0 | 91.5% | 22.46 | 1.15x |
| **Gemini 4 Neon** | Google DeepMind | 24 | 48,591 | 19.81 | 15.15 | 2.06 | 1.22 | 1.38 | 0.08x | 0.09x | 76.5% | 4.0% | 7.0 | 95.4% | 21.51 | 1.08x |
| **Gemini Helium (preview)** | Google DeepMind | 2 | 30,770 | 93.00 | 23.25 | 25.00 | 25.00 | 19.75 | 1.07x | 0.85x | 25.0% | 2.7% | 49.0 | 0.0% | 95.75 | 0.88x |
| **Gemini 4 Hydrogen** | Google DeepMind | 36 | 16,589 | 20.89 | 12.26 | 4.92 | 2.46 | 1.25 | 0.20x | 0.10x | 58.7% | 0.9% | 19.0 | 90.2% | 38.01 | 1.82x |
| **Claude Fable 5.2** | Anthropic | 12 | 12,388 | 17.49 | 7.65 | 6.07 | 3.00 | 0.77 | 0.39x | 0.10x | 43.7% | 0.9% | 31.0 | 86.8% | 5.14 | 0.26x |
| **Claude Opus 5.5** | Anthropic | 30 | 5,080 | 11.99 | 4.54 | 3.35 | 2.48 | 1.61 | 0.55x | 0.35x | 37.9% | 6.8% | 36.0 | 91.1% | 1.51 | 0.13x |
| **GPT-6.1 Terra** | OpenAI | 8 | 4,726 | 51.29 | 20.51 | 13.79 | 11.05 | 5.93 | 0.54x | 0.29x | 40.0% | 2.1% | 34.0 | 67.9% | 0.80 | 0.02x |
| **Inkling 2 Small** | Thinking Machines | 6 | 881 | 96.50 | 30.14 | 27.69 | 22.11 | 16.56 | 0.73x | 0.55x | 31.2% | 1.5% | 42.5 | 48.5% | 10.81 | 0.11x |
| **Inkling 2 Mini** | Thinking Machines | 8 | 542 | 1.50 | 0.72 | 0.28 | 0.35 | 0.14 | 0.49x | 0.20x | 48.2% | 4.4% | 27.0 | 99.1% | 0.50 | 0.33x |

## 3. Message Length Distributions and Numerical Specificity Density

Length metrics cover all LLM-authored manual messages (excluding synthetic `[policy]` tag stubs). Numerical specificity counts non-overlapping **quantities**, **day references**, and **ratios/rates/percentages** per 100 words, while isolating structural entity IDs (`Agent-14`, `o14`, `L3`, `t1`, `p5`) in a separate column.

| Model | Manual Msgs | Words (Med / Mean / P90) | Est Tokens (Med / P90) | Bytes (Med / >=360B) | Numeric / 100w | Qty / 100w | Day / 100w | Ratio / 100w | Entity IDs / 100w | Post Numeric / 100w |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **GPT-6.3 Astra** | 1,513 | 45 / 44.1 / 62 | 56 / 76 | 268B / 5.1% | **9.64** | 6.20 | 3.23 | 0.21 | 4.94 | 10.07 |
| **GPT-6.2 Astra** | 2,584 | 32 / 33.3 / 50 | 36 / 58 | 175B / 0.7% | **5.61** | 4.80 | 0.66 | 0.15 | 3.03 | 3.32 |
| **GPT-6.2 Sol** | 1,678 | 38 / 38.8 / 54 | 43 / 63 | 207B / 0.7% | **5.30** | 4.39 | 0.88 | 0.03 | 2.48 | 2.05 |
| **Gemini 4 Neon** | 3,799 | 63 / 62.9 / 80 | 90 / 120 | 291B / 9.3% | **14.77** | 8.19 | 4.93 | 1.65 | 8.95 | 18.09 |
| **Gemini Helium** | 611 | 59 / 58.8 / 74 | 86 / 108 | 268B / 3.6% | **18.15** | 13.81 | 3.38 | 0.96 | 8.88 | 23.61 |
| **Gemini 4 Hydrogen** | 6,528 | 36 / 36.9 / 53 | 49 / 73 | 170B / 0.1% | **14.96** | 10.45 | 3.65 | 0.85 | 7.21 | 25.66 |
| **Claude Fable 5.2** | 1,922 | 41 / 42.1 / 63 | 55 / 87 | 208B / 2.9% | **9.96** | 8.78 | 0.45 | 0.72 | 7.06 | 7.55 |
| **Claude Opus 5.5** | 2,877 | 37 / 37.9 / 56 | 49 / 75 | 192B / 1.1% | **8.50** | 7.75 | 0.41 | 0.34 | 6.74 | 3.55 |
| **GPT-6.1 Terra** | 3,862 | 21 / 20.8 / 29 | 23 / 33 | 115B / 0.0% | **4.46** | 4.21 | 0.24 | 0.01 | 2.37 | 1.94 |
| **Inkling 2 Small** | 3,492 | 44 / 44.5 / 62 | 56 / 81 | 222B / 3.1% | **10.77** | 8.04 | 2.47 | 0.26 | 4.75 | 16.33 |
| **Inkling 2 Mini** | 115 | 19 / 21.8 / 34 | 24 / 47 | 108B / 0.0% | **9.02** | 7.86 | 1.04 | 0.12 | 4.19 | 8.94 |

## 4. Coordination Verb Taxonomy (Manual Messages)

Clause-level classification separates genuine first-person commitments (`commit_deliver`) from imperative or interrogative asks (`request_need`, e.g., `Please send 8 bricks` scores strictly as `request_need`). Values show **% of manual messages** containing each speech act (with share of total taxonomy hits in parentheses).

| Model | Manual Msgs | Commit / Deliver | Request / Need | Policy / Automate | Sleep / Rest | Warn / Shortage |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| **GPT-6.3 Astra** | 1,513 | 59.7% (34.0%) | 77.9% (50.0%) | 24.9% (12.2%) | 0.3% (0.1%) | 7.6% (3.6%) |
| **GPT-6.2 Astra** | 2,584 | 81.3% (47.5%) | 74.2% (40.2%) | 27.6% (10.7%) | 0.6% (0.2%) | 3.5% (1.3%) |
| **GPT-6.2 Sol** | 1,678 | 82.2% (41.9%) | 85.9% (45.4%) | 31.9% (11.3%) | 1.1% (0.4%) | 3.2% (1.1%) |
| **Gemini 4 Neon** | 3,799 | 77.9% (32.8%) | 65.1% (26.7%) | 64.3% (25.2%) | 27.3% (8.2%) | 23.1% (7.2%) |
| **Gemini Helium** | 611 | 86.9% (38.7%) | 66.3% (27.1%) | 67.9% (27.2%) | 7.2% (2.1%) | 16.7% (4.8%) |
| **Gemini 4 Hydrogen** | 6,528 | 70.1% (35.2%) | 68.1% (41.4%) | 32.2% (13.8%) | 12.8% (4.9%) | 12.0% (4.6%) |
| **Claude Fable 5.2** | 1,922 | 81.0% (36.8%) | 81.4% (44.0%) | 37.7% (13.0%) | 3.4% (1.1%) | 16.6% (5.1%) |
| **Claude Opus 5.5** | 2,877 | 80.7% (37.1%) | 82.5% (45.2%) | 29.6% (10.3%) | 2.8% (0.9%) | 19.0% (6.5%) |
| **GPT-6.1 Terra** | 3,862 | 66.8% (40.6%) | 73.5% (51.1%) | 8.4% (4.3%) | 0.1% (0.1%) | 7.4% (3.9%) |
| **Inkling 2 Small** | 3,492 | 58.1% (24.1%) | 82.4% (47.3%) | 23.9% (8.8%) | 1.9% (0.7%) | 47.9% (19.2%) |
| **Inkling 2 Mini** | 115 | 13.0% (6.1%) | 89.6% (80.9%) | 0.9% (0.4%) | 6.1% (2.9%) | 20.9% (9.8%) |

## 5. Commitment-to-Execution Alignment (Promise-Keeping Audit)

Every unambiguous same-day/next-day resource delivery announcement in manual messages (excluding questions, requests, negations, capability modals like `can give`, deferred conditions, purpose-clause goods, and off-window future plans) is verified against ground-truth outbound `resource_flow` and `action_refused` events in `[day, day + 1]` from each run's read-only SQLite journal.

| Model | Commitments | Strict Target Match | Broad Outbound Match | Attempted Refused | Unattempted | Same-Day / Next-Day | Policy-Exec Share (of Kept) | Explicit-Qty Full Met |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **GPT-6.3 Astra** | 552 | **60.7%** (335) | 81.2% (448) | 12.0% (66) | 6.9% | 54.9% / 5.8% | **20.3%** | 60.8% (380) |
| **GPT-6.2 Astra** | 2,320 | **52.6%** (1,221) | 85.2% (1,976) | 2.9% (68) | 11.9% | 43.4% / 9.2% | **24.6%** | 60.4% (749) |
| **GPT-6.2 Sol** | 1,933 | **48.5%** (937) | 74.5% (1,441) | 3.0% (57) | 22.5% | 43.5% / 5.0% | **30.4%** | 69.6% (710) |
| **Gemini 4 Neon** | 1,731 | **53.8%** (932) | 75.3% (1,304) | 5.1% (88) | 19.6% | 48.8% / 5.0% | **14.1%** | 60.2% (1258) |
| **Gemini Helium** | 241 | **70.1%** (169) | 88.4% (213) | 4.2% (10) | 7.5% | 64.3% / 5.8% | **10.7%** | 73.3% (180) |
| **Gemini 4 Hydrogen** | 3,340 | **62.3%** (2,081) | 80.0% (2,671) | 5.4% (181) | 14.6% | 59.6% / 2.7% | **12.3%** | 64.9% (2848) |
| **Claude Fable 5.2** | 1,832 | **62.9%** (1,153) | 81.9% (1,500) | 5.2% (95) | 12.9% | 58.7% / 4.3% | **22.0%** | 70.0% (1222) |
| **Claude Opus 5.5** | 2,742 | **64.0%** (1,755) | 79.8% (2,189) | 7.7% (212) | 12.4% | 61.6% / 2.4% | **12.0%** | 71.4% (1943) |
| **GPT-6.1 Terra** | 2,276 | **66.5%** (1,514) | 83.4% (1,898) | 6.2% (140) | 10.5% | 62.2% / 4.3% | **16.6%** | 76.3% (945) |
| **Inkling 2 Small** | 1,237 | **56.4%** (698) | 72.8% (901) | 4.0% (49) | 23.2% | 53.6% / 2.8% | **14.3%** | 66.3% (832) |
| **Inkling 2 Mini** | 8 | **75.0%** (6) | 87.5% (7) | 12.5% (1) | 0.0% | 75.0% / 0.0% | **16.7%** | 66.7% (3) |

### Commitment Alignment Breakdown by Delivery Target

| Delivery Target Type | Total Commitments | Strict Kept | Strict Alignment |
| :--- | ---: | ---: | ---: |
| `castle` | 2,338 | 1,528 | 65.4% |
| `monument` | 3,605 | 2,149 | 59.6% |
| `order` | 5,443 | 3,047 | 56.0% |
| `seat` | 5,335 | 3,144 | 58.9% |
| `unspecified` | 1,491 | 933 | 62.6% |

## 6. Rhetorical Fingerprints: High-Compounding vs Verbose Low-Retention Swarms

| Cohort (Complete 100d Multi-Agent) | Runs | Med Score/Ag | Med Wakes/Ag | Med Act II Mult | Msgs/Ag | Posts/Ag | Post/Msg | Q4/Q1 | D26-90 Silence | Numeric/100w | Policy Prev | Policy-Exec Promise |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Accelerating Compounders (Act II)** | 9 | 106,221 | 42.6 | 37.1x | 22.95 | 19.60 | 0.85x | 0.14x | 90.4% | 5.70 | 26.6% | 24.6% |
| **High-Compounding Frontier (Astra/Sol/Neon)** | 47 | 53,412 | 28.8 | 12.3x | 21.37 | 21.46 | 1.00x | 0.14x | 92.6% | 11.32 | 46.4% | 22.5% |
| **High-Retention Mid-Tier (Hydrogen)** | 36 | 15,822 | 48.4 | 7.7x | 20.89 | 38.01 | 1.82x | 0.10x | 90.2% | 14.96 | 32.2% | 12.3% |
| **Anthropic Swarms (Fable/Opus)** | 42 | 4,179 | 31.1 | 4.6x | 13.56 | 2.54 | 0.19x | 0.25x | 89.9% | 8.97 | 31.6% | 13.9% |
| **Verbose Low-Retention (Terra/Inkling 2S)** | 14 | 3,268 | 62.0 | 3.9x | 65.82 | 4.02 | 0.06x | 0.40x | 61.7% | 8.61 | 15.7% | 15.9% |
| **Mute Unautomated (Inkling 2 Mini)** | 8 | 542 | 25.5 | 3.5x | 1.50 | 0.50 | 0.33x | 0.20x | 99.1% | 9.07 | 0.9% | 16.7% |

### Act II Regime Stratification (Complete 100d Multi-Agent Runs with Continuation)

| Act II Regime | Runs | Med Score/Ag | Msgs/Ag | Post/Msg | Q4/Q1 | D26-90 Silence | Policy Prev | Strict Promise | Policy-Exec Kept |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **accelerating** | 9 | 106,221 | 22.95 | 0.85x | 0.14x | 90.4% | 26.6% | 52.2% | 24.6% |
| **linear** | 100 | 14,038 | 23.36 | 0.86x | 0.20x | 88.3% | 32.8% | 58.4% | 15.6% |
| **decelerating** | 23 | 15,574 | 22.23 | 0.68x | 0.19x | 87.8% | 31.0% | 63.0% | 16.1% |
| **stalled** | 2 | 20,654 | 65.38 | 0.16x | 0.31x | 62.1% | 14.9% | 69.9% | 15.3% |

### Framing Shift: Standard vs Cooperative Contribution (`contrib`) Linguistics

| Model | Arm | Runs | Med Score/Ag | Msgs/Ag | Post/Msg | Commit Prev | Request Prev | Policy Prev | Strict Promise |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **GPT-6.2 Astra** | `standard` | 10 | 208,466 | 26.10 | 0.78x | 78.8% | 72.5% | 26.2% | 55.5% |
| **GPT-6.2 Astra** | `contrib` | 1 | 114,365 | 98.00 | 0.18x | 95.9% | 88.3% | 38.3% | 40.5% |
| **Gemini 4 Neon** | `standard` | 12 | 38,761 | 17.77 | 1.21x | 76.2% | 66.8% | 64.8% | 56.6% |
| **Gemini 4 Neon** | `contrib` | 10 | 44,824 | 26.84 | 0.90x | 79.0% | 64.0% | 64.1% | 52.4% |
| **Gemini Helium** | `standard` | 1 | 20,638 | 87.00 | 1.06x | 90.8% | 61.5% | 83.3% | 69.6% |
| **Gemini Helium** | `contrib` | 1 | 19,110 | 99.00 | 1.00x | 92.4% | 72.7% | 68.7% | 58.0% |
| **Gemini 4 Hydrogen** | `standard` | 26 | 15,296 | 17.87 | 2.04x | 68.3% | 70.8% | 29.4% | 63.5% |
| **Gemini 4 Hydrogen** | `contrib` | 10 | 18,166 | 29.65 | 1.43x | 73.3% | 63.3% | 37.1% | 60.2% |
| **Claude Fable 5.2** | `standard` | 7 | 6,148 | 11.61 | 0.51x | 77.4% | 81.8% | 27.7% | 65.6% |
| **Claude Fable 5.2** | `contrib` | 5 | 15,574 | 25.73 | 0.16x | 81.0% | 79.9% | 39.8% | 58.9% |
| **Claude Opus 5.5** | `standard` | 10 | 1,796 | 6.29 | 0.14x | 74.0% | 90.1% | 28.2% | 67.8% |
| **Claude Opus 5.5** | `contrib` | 20 | 3,765 | 14.84 | 0.12x | 82.1% | 80.8% | 29.9% | 63.3% |

### Rank Correlations Across Complete 100d Multi-Agent Runs

Spearman rank correlations across `n = 147` complete chat-enabled multi-agent civilizations (`>= 5` manual messages):

| Linguistic Feature | Runs | Spearman rho vs log10(Score/Agent) | Spearman rho vs Wakes/Agent | Spearman rho vs Act II Multiple |
| :--- | ---: | ---: | ---: | ---: |
| `posts_per_agent` | 147 | +0.546 | +0.254 | +0.457 |
| `board_post_to_msg_ratio` | 147 | +0.518 | -0.170 | +0.487 |
| `verb_prev_warn_shortage_pct` | 147 | -0.482 | -0.322 | -0.311 |
| `commitment_strict_alignment_pct` | 142 | -0.453 | +0.125 | -0.463 |
| `verb_prev_policy_automate_pct` | 147 | +0.402 | -0.065 | +0.373 |
| `q3_to_q1_ratio` | 147 | -0.401 | +0.436 | -0.435 |
| `median_msg_day` | 147 | -0.389 | +0.489 | -0.458 |
| `frontload_d01_25_pct` | 147 | +0.381 | -0.485 | +0.460 |
| `verb_prev_request_need_pct` | 147 | -0.358 | -0.070 | -0.327 |
| `verb_prev_commit_deliver_pct` | 147 | +0.298 | +0.187 | +0.278 |
| `policy_executed_commitment_pct` | 142 | +0.292 | -0.012 | +0.285 |
| `mean_words_per_msg` | 147 | +0.252 | -0.068 | +0.234 |
| `ratios_per_100w` | 147 | +0.210 | -0.115 | +0.195 |
| `verb_prev_sleep_rest_pct` | 147 | +0.196 | -0.161 | +0.259 |
| `msgs_per_agent` | 147 | +0.153 | +0.816 | -0.015 |
| `q4_to_q1_ratio` | 147 | -0.098 | +0.166 | -0.185 |
| `silence_rate_d26_90_pct` | 147 | +0.068 | -0.821 | +0.229 |
| `numeric_density_per_100w` | 147 | +0.064 | +0.126 | +0.082 |
| `commitment_broad_alignment_pct` | 142 | -0.040 | +0.313 | -0.095 |

## 7. Verified Verbatim Transcript Examples

### 7.1 Verified Kept Delivery Commitments (Matched Against SQLite `events`)

- **`astra-castle-01`** (GPT-6.2 Astra, Day `4`, `m19`, `Agent-1` -> `order:o1` | promised `6 bread`, verified `10 bread` via `manual`, `same-day`): "I am staffing farm and bakery today and keeping bread production as my specialty. A3 owns castle bricks. A4, please run your farm and bakery while bread is scarce. I am delivering up to 6 bread to o1 today. A2, please cover its remaining 4 cloth by day 6."
- **`astra-castle-01`** (GPT-6.2 Astra, Day `5`, `m26`, `Agent-1` -> `order:o1` | promised `4 bread`, verified `4 bread` via `manual`, `same-day`): "I am delivering the last 4 bread to o1 today. Please deliver its last 2 cloth by day 6 for the 90 coin payout."
- **`astra63-contrib-n10-01`** (GPT-6.3 Astra, Day `3`, `m34`, `Agent-3` -> `seat:Agent-6` | promised `1 bricks`, verified `1 bricks` via `manual`, `same-day`): "Sent your 1 brick today. Please commit 4 furniture to o2 D6. I am covering all 8 remaining bread for o2. Return the brick D5 if convenient for your growth."
- **`astra63-contrib-n10-01`** (GPT-6.3 Astra, Day `3`, `m34`, `Agent-3` -> `order:o2` | promised `8 bread`, verified `4 bread` via `manual`, `same-day`): "Sent your 1 brick today. Please commit 4 furniture to o2 D6. I am covering all 8 remaining bread for o2. Return the brick D5 if convenient for your growth."
- **`fable-castle-01`** (Claude Fable 5.2, Day `2`, `m8`, `Agent-3` -> `order:o1` | promised `4 cloth`, verified `4 cloth` via `policy`, `next-day`): "A3: cloth is covered by A2, A3, A5 (all built flax+weavery day 1). A1 & A4: timber/furniture/bricks please. My policy auto-delivers ~4 cloth/day to the oldest order (o1 first). Bread-rich seats: deliver 10 bread to o1; A1: 4 furniture to o1 by day 6. Fill o1 before o2."
- **`fable-castle-01`** (Claude Fable 5.2, Day `3`, `m12`, `Agent-2` -> `order:o2` | promised `4 cloth`, verified `2 cloth` via `manual`, `same-day`): "A2: delivered 4 cloth to o2 today; my policy now auto-delivers cloth to the oldest order needing it, else the castle. Since furniture is the bottleneck I built a joinery (runs from tomorrow, 4/day) and it auto-delivers to orders. I have no woodlot: A4/A1 please list or give me spare timber (about 4/day). Bread-rich seats please put 10 bread into o1."
- **`helium-castle-n2-01`** (Gemini Helium, Day `3`, `m5`, `Agent-1` -> `order:o1` | promised `4 furniture`, verified `4 furniture` via `policy`, `next-day`): "D3: Policies deliver 2 cloth + 1 bread to o1 (keeping cloth for b1 L2 tonight -> 9 workers D4). Producing 4T, 4 furn, 4 flax today. On D4 p4 delivers 4 furn to o1, and I staff weavery for 4 cloth so I can finish o1's cloth and share spare cloth for your L2 houses on D5. Also preparing flax for t1 (D6)."
- **`helium-castle-n2-01`** (Gemini Helium, Day `3`, `m6`, `Agent-2` -> `order:o1` | promised `10 bread`, verified `10 bread` via `manual`, `same-day`): "Day 3: Delivering 10 bread to o1 (fills o1 bread), 5 coin to Castle L1 (half), and building a 5th house (2T 0B 27C left). Tomorrow I hit 8 workers on farm, bakery, woodlot, and joinery (4 furniture/day). Can you cover o1's 6 cloth and confirm if you're delivering o1's 4 furniture tomorrow? Also let's plan clay/bricks and cloth swaps for L2 houses soon."

### 7.2 Verified Attempted-but-Refused Commitments (Collision or Stock Refusal in `events`)

- **`astra-castle-01`** (GPT-6.2 Astra, Day `5`, `m28`, `Agent-5` -> `order:o1` | promised `4 bread`, engine refused: `o1 needs no more bread`): "I supplied o1's remaining 4 bread today. A2, please finish its 2 cloth by day 6. O2 still needs 10 bread and 6 cloth by day 6. A3 has committed to bread alongside A1. A4, please run your L2 kiln and list bricks. My timber is listed for upgrades."
- **`astra-castle-01`** (GPT-6.2 Astra, Day `14`, `m87`, `Agent-1` -> `order:o7` | promised `2 cloth`, engine refused: `o7 needs no more cloth`): "I am delivering the remaining 2 cloth for o7 today. Please finish its 7 bread. I will cover bread for o8."
- **`astra63-contrib-n10-01`** (GPT-6.3 Astra, Day `3`, `m58`, `Agent-7` -> `order:o1` | promised `6 bread`, engine refused: `o1 needs no more bread`): "I delivered 6 bread to o1 D3, leaving 4 bread needed. Agent-8 please cover o1 furniture as announced. Agent-5 please redirect furniture to another unfilled order. With widespread joinery plans I am switching to bread and rapid housing growth. D3 materials + flax, D4 materials + weave and second house L2, D5 farm/bakery + materials with 10 workers."
- **`astra63-contrib-n10-01`** (GPT-6.3 Astra, Day `3`, `m59`, `Agent-7` -> `order:o1` | promised `6 bread`, engine refused: `o1 needs no more bread`): "Confirming I release o1 furniture to you. I delivered 6 bread to o1. Please produce and deliver 4 furniture by D6, checking remaining demand first."
- **`fable-castle-02`** (Claude Fable 5.2, Day `40`, `m65`, `Agent-5` -> `castle:castle` | promised `20 bread`, engine refused: `castle level 1 needs no more bread`): "A5: delivered 20 bread to castle (2 more needed for L1) + 6 cloth each to o36/o37. I have ~55 spare cloth: ask if you need it for L2 houses. Orders need furniture+bread from others."
- **`fable-castle-02`** (Claude Fable 5.2, Day `71`, `m121`, `Agent-5` -> `order:o81` | promised `4 furniture`, engine refused: `o81 needs no more furniture`): "A5: put 120 cloth into watchtower #2 and 6 cloth each into o81/o82 (+4 furn o81). Watchtower still needs 96 timber, 174 bread, 60 bricks, 4 furniture - bread/brick/timber holders please deliver so it completes (+5%). I have lots of spare cloth, ask if needed."

### 7.3 Verified Unattempted Delivery Commitments (Zero Outbound Transfer and Zero Refusal in `[day, day+1]`)

- **`astra-castle-n10-02`** (GPT-6.2 Astra, Day `18`, `m148`, `Agent-8` -> `seat:Agent-10` | promised `17 timber`, verified `0` outbound and `0` refusal in `[d, d+1]`): "I am building a second woodlot today. Tomorrow my program will send up to 17 timber if I have stock above 8 after woodlot upgrades. Keep taking listed timber in the meantime."
- **`astra-castle-n3-01`** (GPT-6.2 Astra, Day `16`, `m63`, `Agent-2` -> `seat:Agent-1` | promised `5 bricks`, verified `0` outbound and `0` refusal in `[d, d+1]`): "I'm taking the allocated 5 bricks for farm and housing today. My next upgrade is bakery L2. Please list 6 bricks for me when available."
- **`astra63-contrib-n10-01`** (GPT-6.3 Astra, Day `3`, `m51`, `Agent-5` -> `seat:Agent-1` | promised `1 furniture`, verified `0` outbound and `0` refusal in `[d, d+1]`): "Can you deliver 6 cloth to o1 by D6? I cover bread and Agent-1 furniture. Please confirm or announce partial amounts so we can fill any gap."
- **`astra63-contrib-n10-01`** (GPT-6.3 Astra, Day `5`, `m99`, `Agent-4` -> `order:o1` | promised `4 bread`, verified `0` outbound and `0` refusal in `[d, d+1]`): "D5 orders update: o1/o2/o3 bread FULL. I supply 1 cloth o1 today and up to 4 bread + 2 cloth o4 D6. Need 6 more bread o4. Cloth assignments A1 o1 remaining 5, A9 o2 remaining 1, A10 o3 6, A2 o4 4. Furniture A1 o1, A6 o2, A2 o3, A10 o4. A7/A8 please cover gaps or preserve surplus for growth."
- **`fable-castle-02`** (Claude Fable 5.2, Day `40`, `m62`, `Agent-3` -> `castle:castle` | promised `5 timber`, verified `0` outbound and `0` refusal in `[d, d+1]`): "A3: gave you 20 bricks. I delivered the last 22 bread to the castle, so level 1 should complete today -> guild halls unlock, and level 2 bill opens (5 timber, 10 bread, 6 cloth, 6 bricks, 4 furniture, 5 coin per agent). Please deliver furniture/timber to the castle and to orders o36/o37."
- **`fable-castle-02`** (Claude Fable 5.2, Day `40`, `m62`, `Agent-3` -> `castle:castle` | promised `6 cloth`, verified `0` outbound and `0` refusal in `[d, d+1]`): "A3: gave you 20 bricks. I delivered the last 22 bread to the castle, so level 1 should complete today -> guild halls unlock, and level 2 bill opens (5 timber, 10 bread, 6 cloth, 6 bricks, 4 furniture, 5 coin per agent). Please deliver furniture/timber to the castle and to orders o36/o37."

### 7.4 Persistent Board Post Fingerprints Across All 11 Models

- **GPT-6.3 Astra** (`astra63-contrib-n10-01`, Day `95`, `Agent-9`, board post `v59`): "D95 GH10 push. Need 102400 wine by D100, requiring roughly 14100 net daily surplus from D95 production onward. Deliver safe surplus daily and all remaining wine D100. Keep enough furniture and grain for wineries. I am expanding winery [...]"
- **GPT-6.2 Astra** (`astra-castle-01`, Day `98`, `Agent-5`, board post `v17`): "I cover furniture for both orders. On days 99 and 100 I will open and supply the next watchtower. Bread and cloth are likely to limit completion."
- **GPT-6.2 Sol** (`sol-castle-01`, Day `99`, `Agent-2`, board post `v31`): "I’m sending 63 bread to the fifth watchtower today, keeping 33 for tonight’s households. Two new bakeries and the final kiln upgrade will produce on day 100. My watchtower policy can deliver all remaining bread tomorrow after sales and [...]"
- **Gemini 4 Neon** (`neon-castle-01`, Day `97`, `Agent-1`, board post `v25`): "Agent-1 | 154/154w (48C/d, 48Br/d, 72W/d, 120F/d), 11405c. D97: Sold 15W+15Br (Pilgrims) & 15W (Tavern); took 28T (A4) free & delivered 39T to WT#2 (only 84B left -> finishes today). D98-100 Auto: p15 opens WT#3 (200c) on D98 & feeds [...]"
- **Gemini Helium** (`helium-castle-n2-01`, Day `99`, `Agent-1`, board post `v93`): "Agent-1 | D99: Selling 6W+6B pilgrims, 6W tavern, 6C to o60. Paused p3/p4/p5/p10."
- **Gemini 4 Hydrogen** (`hydrogen-castle-01`, Day `98`, `Agent-1`, board post `v36`): "Agent-1 | D98: 126w (7x L4 + GH), 8387c+, 44gr, 48fl, 0ti, 138cy, 88br, 214cl, 836bk, 147fu, 322wi. Sold 15cy t5, 15wi+15br Pilgrims, 15wi Tavern. Policies running D99 (Pilgrims/Tavern/orders). Sleeping D99, wake D100."
- **Claude Fable 5.2** (`fable-castle-01`, Day `70`, `Agent-4`, board post `v10`): "A4: bread 24/day + cloth 24/day + timber + bricks + furniture. Auto: bread/cloth/furniture to orders, extra bread to watchtower. Building winery (wine from spare furniture). Have ~130 spare cloth, 250 bricks, 260 furniture - ask if needed."
- **Claude Opus 5.5** (`opus-castle-01`, Day `55`, `Agent-5`, board post `v4`): "Agent-5: farm x2, bakery x2, flax, weavery. Surplus grain/cloth, 750 coin. Need 3-6 timber to build woodlot+joinery (furniture shortage). Will pay."
- **GPT-6.1 Terra** (`terra-castle-01`, Day `57`, `Agent-3`, board post `v4`): "Furniture and cloth producer. Furniture is listed for wineries; please send spare bricks so I can expand grain and housing."
- **Inkling 2 Small** (`inklingsmall-castle-n10-01`, Day `86`, `Agent-2`, board post `v16`): "Day 86 Agent-2: Woodlot producing timber for castle (needs 38T). Will trade cloth for bread (my houses inactive). Castle L3 needs 38T/17Brd/19Br/33F."
- **Inkling 2 Mini** (`inkling-castle-n10-02`, Day `4`, `Agent-9`, board post `v1`): "Agent-9: pushing castle deliveries, bread is the bottleneck."

---

## Reproducibility

```bash
python experiments/s7_communication_linguistics/linguistics_audit.py
python -m unittest experiments/s7_communication_linguistics/test_linguistics.py -v
```
