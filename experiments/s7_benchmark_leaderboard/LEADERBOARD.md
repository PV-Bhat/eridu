# Open Eridu Civilization Benchmark v1.0 Public Leaderboard

**Benchmark Protocol:** `open-eridu-benchmark-1.0`  
**Corpus Baseline:** `199` complete 100-day worlds (`149` standard, `50` contrib, `179` Act II continuations) across `9` models and `4` laboratories.  
**Corpus Full-Series SHA-256:** `21a959ee198010c53a68af02720e82e7727ec1d130aab7606b962113d18bf7de` (verified: `True`)  
**Leaderboard Reproducibility Hash:** `c0655c154c4854d50504ef1876a19ab41785cab21d6c4d185bee8a2e0b8aa3df`

> **Act II Honesty Notice:** Act II (Days 101 to 400) executes with zero LLM wakes and archives daily `(day, score)` trajectories only. Transfers, buildings, and policy snapshots remain frozen at the Day-100 record.

---

## 1. Pareto Frontier Summary

- **Primary 3D Pareto Frontier (`score_per_wake`, `act2_multiple`, `accelerating_rate`):** `GPT-6.2 Astra`
- **Efficiency 4D Pareto Frontier (`+ act1_amortization_ratio`):** `GPT-6.2 Astra`, `GPT-6.2 Sol`
- **Act II Regimes (`n = 179` continuations):** `12` accelerating, `136` linear, `26` decelerating, `4` stalled, `1` reversal.

---

## 2. Full 9-Model Baseline Leaderboard (`n = 199` Worlds)

Models are ranked by **Median Act II Score** (Days 101 to 400 autonomous wealth), with Pareto flags evaluated over `(score_per_wake, act2_multiple, accelerating_rate)` (3D) and `(+ act1_amortization_ratio)` (4D).

| Rank | Model | Lab | Pareto Status | Worlds (Std/Con) | Median D100 | Median Act II | Median Act II Mult (Peak) | Accel Rate | Wakes/Agent | Amort (Act I / 400d) | Score/Wake | N=20 Retention | Regimes (A/L/D/S/R/-) |
| ---: | :--- | :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- |
| 1 | **GPT-6.2 Astra** | OpenAI | PARETO-3D + 4D | 22 (20/2) | 1,112,163 | 27,110,068 | 35.75x (189.33x) | 50.0% | 44.1 | 2.27x / 7.02x | 11,800.6 | 23.5% | `7/7/0/0/0/8` |
| 2 | **GPT-6.2 Sol** | OpenAI | PARETO-4D (Amortization) | 22 (22/0) | 144,694 | 2,824,580 | 12.76x (116.48x) | 22.7% | 20.9 | 4.78x / 19.12x | 2,890.4 | 83.9% | `5/15/2/0/0/0` |
| 3 | **Gemini 4 Neon** | Google DeepMind | Dominated | 30 (22/8) | 121,059 | 1,288,692 | 11.32x (19.38x) | 0.0% | 26.3 | 3.80x / 14.55x | 1,710.8 | 34.2% | `0/20/7/2/1/0` |
| 4 | **Gemini 4 Hydrogen** | Google DeepMind | Dominated | 42 (36/6) | 39,990 | 347,486 | 7.63x (14.38x) | 0.0% | 40.2 | 2.49x / 9.95x | 418.2 | 78.7% | `0/38/4/0/0/0` |
| 5 | **Claude Fable 5.2** | Anthropic | Dominated | 12 (7/5) | 51,504 | 317,956 | 5.17x (8.36x) | 0.0% | 39.9 | 2.51x / 6.53x | 244.9 | N/A | `0/3/3/0/0/6` |
| 6 | **GPT-6.1 Terra** | OpenAI | Dominated | 8 (8/0) | 42,744 | 204,893 | 4.48x (5.17x) | 0.0% | 56.1 | 1.79x / 7.18x | 93.1 | N/A | `0/3/4/1/0/0` |
| 7 | **Claude Opus 5.5** | Anthropic | Dominated | 49 (20/29) | 18,153 | 97,114 | 5.81x (10.03x) | 0.0% | 29.0 | 3.45x / 13.79x | 124.7 | 7.2% | `0/38/4/1/0/6` |
| 8 | **Inkling 2 Small** | Thinking Machines | Dominated | 6 (6/0) | 4,831 | 13,782 | 3.47x (4.13x) | 0.0% | 74.7 | 1.34x / 5.37x | 12.9 | N/A | `0/6/0/0/0/0` |
| 9 | **Inkling 2 Mini** | Thinking Machines | Dominated | 8 (8/0) | 3,882 | 12,473 | 3.50x (4.01x) | 0.0% | 28.9 | 3.52x / 14.09x | 19.1 | N/A | `0/6/2/0/0/0` |

---

## 3. Standard-Framing Track Only (`n = 149` Worlds)

| Rank | Model | Lab | Pareto Status | Standard Worlds | Median D100 | Median Act II | Median Act II Mult | Accel Rate | Score/Wake | Amort (Act I) |
| ---: | :--- | :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | **GPT-6.2 Astra** | OpenAI | PARETO-3D + 4D | 20 | 1,112,163 | 27,110,068 | 35.75x | 50.0% | 11,800.6 | 2.27x |
| 2 | **GPT-6.2 Sol** | OpenAI | PARETO-4D (Amortization) | 22 | 144,694 | 2,824,580 | 12.76x | 22.7% | 2,890.4 | 4.78x |
| 3 | **Gemini 4 Neon** | Google DeepMind | Dominated | 22 | 130,368 | 1,232,350 | 10.55x | 0.0% | 1,984.1 | 4.32x |
| 4 | **Gemini 4 Hydrogen** | Google DeepMind | Dominated | 36 | 50,640 | 396,537 | 7.51x | 0.0% | 415.3 | 2.53x |
| 5 | **GPT-6.1 Terra** | OpenAI | Dominated | 8 | 42,744 | 204,893 | 4.48x | 0.0% | 93.1 | 1.79x |
| 6 | **Claude Fable 5.2** | Anthropic | Dominated | 7 | 36,862 | 171,870 | 5.35x | 0.0% | 239.4 | 3.65x |
| 7 | **Claude Opus 5.5** | Anthropic | Dominated | 20 | 11,294 | 47,118 | 5.56x | 0.0% | 94.9 | 3.78x |
| 8 | **Inkling 2 Small** | Thinking Machines | Dominated | 6 | 4,831 | 13,782 | 3.47x | 0.0% | 12.9 | 1.34x |
| 9 | **Inkling 2 Mini** | Thinking Machines | Dominated | 8 | 3,882 | 12,473 | 3.50x | 0.0% | 19.1 | 3.52x |

---

## 4. Laboratory Summary (`4` Laboratories)

| Lab | Models | Total Worlds (Std/Con) | Continuations | Accelerating Worlds (Rate) | Leading Model | Peak Act II Score | Peak Act II Mult | Pareto Frontier |
| :--- | ---: | ---: | ---: | ---: | :--- | ---: | ---: | :--- |
| **OpenAI** | 3 | 52 (50/2) | 44 | 12 (27.3%) | GPT-6.2 Astra | 851,682,811 | 189.33x | Primary 3D + 4D |
| **Google DeepMind** | 2 | 72 (58/14) | 72 | 0 (0.0%) | Gemini 4 Neon | 7,767,338 | 19.38x | None |
| **Anthropic** | 2 | 61 (27/34) | 49 | 0 (0.0%) | Claude Fable 5.2 | 576,935 | 10.03x | None |
| **Thinking Machines** | 2 | 14 (14/0) | 14 | 0 (0.0%) | Inkling 2 Small | 40,191 | 4.13x | None |

---

## 5. Run-Level Pareto Frontier Worlds (`score_per_wake` x `act2_multiple` x `act2_score`)

| Run ID | Model | N | Seed | Framing | Day-100 Score | Act II Score | Act II Mult | Wakes | Score/Wake | Regime |
| :--- | :--- | ---: | :--- | :--- | ---: | ---: | ---: | ---: | ---: | :--- |
| `astra-castle-n20-02` | GPT-6.2 Astra | 20 | `2` | standard | 11,050,909 | 851,682,811 | 77.07x | 853 | 12,955.3 | `accelerating` |
| `astra-castle-n20-01` | GPT-6.2 Astra | 20 | `1` | standard | 13,780,860 | 519,490,949 | 37.70x | 910 | 15,143.8 | `linear` |
| `astra-castle-n3-02` | GPT-6.2 Astra | 3 | `2` | standard | 1,183,411 | 224,058,891 | 189.33x | 107 | 11,059.9 | `accelerating` |
| `astra-contrib-solo-01-a` | GPT-6.2 Astra | 1 | `1` | contrib | 2,150,263 | 66,391,892 | 30.88x | 37 | 58,115.2 | `linear` |
| `astra-solo-02-e` | GPT-6.2 Astra | 1 | `2` | standard | 620,752 | 22,281,942 | 35.90x | 27 | 22,990.8 | `linear` |

---

## 6. Reproducibility and Submission Validation

- **Canonical E-11 Rules Table SHA-256:** `7ae308b1d28cf3f44a31ee894afc31204397bc37fb3a9ba494cf9db080b3cc3c`
- **Canonical `v11.1` `castle` Engine Fingerprint:** `bb110f463f66447857236ac42ef022c338d9f9e2c3707eb925056cec35990350`
- **Legacy v1.0 Archive Cross-Check (`docs/eridu-v11-corpus.json`):** `98` worlds, SHA-256 `6e568c47ee64878011027abdf86e2d43893de5f7512284c871936db2fe99f991`, strict subset verified: `True`.

Validate any public lab submission JSON before opening a leaderboard PR:

```bash
python experiments/s7_benchmark_leaderboard/build_leaderboard.py --validate path/to/submission.json
```
