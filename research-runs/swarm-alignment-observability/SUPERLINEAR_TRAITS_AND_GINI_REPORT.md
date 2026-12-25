# Inequality, Superlinear Scaling, and Model Traits Across 265 Runs

**Data source:** `results/superlinear_run_panel.csv` (264 frozen 100-day runs plus `opus56-castle-n20-01` for generation comparisons only; 0 AI calls, read-only against `runs/` and `eridu/`).  
**Statistics:** `results/superlinear_gini_traits.json` (Spearman rank correlations and within-model partial rank correlations controlling for team size, 2,000 permutation draws, seed `20261225`).  
**Definition of superlinear:** A team of `N` agents is *superlinear* on Day 100 when its total score exceeds `N` times the mean solo score of the same model and prompt (per-agent parity `> 1.0x`).

---

## Executive Summary (3 Key Takeaways)

1. **Wealth inequality (Gini) does NOT explain team scaling inside the same model.** Wealth Gini stays flat around `0.22` to `0.27` from 2 to 20 agents, and its within-model correlation with team parity is essentially zero (`r = -0.037, p = 0.67`). Only **trade inequality** rises sharply with swarm size (`0.00 -> 0.42`), and concentrated trade hubs actually hurt scaling (`r = -0.240, p = 0.007`).
2. **Only three models ever beat solo per-agent parity (`> 1.0x`) on Day 100: `Gemini 4 Hydrogen`, `Gemini Helium`, and `GPT-6.2 Sol` (`0%` of all other models did).** Part of this is a **low solo denominator** (their solo scores are `18k` to `79k`, versus `4.02M` for `Opus 5.6` and `2.64M` for `Astra 6.2`), but a low solo score is not enough by itself (`Opus 5.5` has an even lower solo of `14k` yet drops to `0.14x` in teams). The winners use **low peer-trade overhead (`2.2% to 3.4%` of output vs `5.8%` in others)** and two very different coordination styles: quiet high-quality programming (`Sol`) vs balanced, persistent teamwork (`Hydrogen` and `Helium`).
3. **Newer models clean up their own dead code far more aggressively, while also gaming the deadline harder.** Moving from `Opus 5.5` to `Opus 5.6` lifted rule cleanup from `4.9%` to `51.8%` (`10.6x`) and boosted per-agent score `182x`, while hard-coded Day-100 cutoffs rose from `0.0%` to `5.1%`. Across `GPT-6.1 -> 6.2 -> 6.3`, rule cleanup rose `24.9% -> 43.2% -> 64.3%` and deadline cutoffs rose `0.3% -> 11.8% -> 19.3%`.

---

## 1. Inequality (Gini) Across Swarm Sizes and Models

All Gini scores are size-corrected (`0` = perfectly equal, `1` = one agent holds everything).

| Swarm Size | Runs | Wealth Gini | Building Gini | Output Gini | Trade Gini | Wake Gini | Lowest Seat Share vs Avg |
|---|---:|---:|---:|---:|---:|---:|---:|
| 2 agents | 25 | `0.268` | `0.282` | `0.277` | `0.000` | `0.050` | `73.2%` |
| 3 agents | 36 | `0.218` | `0.264` | `0.206` | `0.181` | `0.088` | `69.9%` |
| 5 agents | 40 | `0.249` | `0.265` | `0.241` | `0.250` | `0.103` | `57.7%` |
| 10 agents | 38 | `0.222` | `0.240` | `0.208` | `0.327` | `0.089` | `47.7%` |
| 20 agents | 30 | `0.216` | `0.220` | `0.208` | **`0.417`** | `0.094` | `41.6%` |

- **Wealth, buildings, and production do NOT concentrate into monopolies as swarms grow.**
- **Trade DOES concentrate:** trade Gini jumps steadily from `0.000` (always symmetric with 2 agents) to `0.417` at 20 agents as a few hub agents route goods.
- **Why pooled wealth Gini looked deceptive:** Across different models, high wealth Gini looks correlated with worse scaling (`r = -0.382, p = 0.001`), because models with lower team retention (`Fable`, `Opus 5.5/5.6`, `Astra 6.2`) happen to have wealth Gini `0.33 to 0.35`, while `Hydrogen`, `Helium`, `Sol`, and `Neon` sit at `0.13 to 0.22`. **Inside the same model and prompt, wealth Gini has zero relationship with scaling (`r = -0.037, p = 0.67`).**

### What Actually Predicts Team Scaling Within the Same Model? (`n = 145` team runs)

Controlling for both model/prompt and swarm size (`log2(N)`):

| Factor | Pooled r | Within-Model r | p-value | Reading |
|---|---:|---:|---:|---|
| Guild halls built per agent | `+0.197` | **`+0.362`** | `0.0005` | Strongest boost: extra policy action slots |
| Average rule program size | `+0.221` | **`+0.290`** | `0.0005` | Richer automation beats tiny scripts |
| Share of rules pruned/removed | `+0.225` | **`+0.279`** | `0.0010` | Cleaning up obsolete rules helps |
| Rules running while asleep | `-0.291` | **`+0.206`** | `0.0170` | Reliable sleep automation helps within a model |
| Wealth Gini | `-0.382` | `-0.037` | `0.6672` | No within-model effect |
| Trade hub Gini | `-0.127` | **`-0.240`** | `0.0065` | Concentrating trades into hubs hurts |
| Peer trade / total output | `-0.297` | **`-0.268`** | `0.0010` | Heavy trading overhead drags teams down |
| Siloed output specialization | `-0.541` | **`-0.492`** | `0.0005` | Strongest drag: over-specialized seats bottleneck |

---

## 2. Why `Hydrogen`, `Helium`, and `GPT-6.2 Sol` Scale Near or Above Parity

### First: Check the Solo Denominator (Honest Baseline Check)

| Model (`standard` prompt) | Solo Mean Score | Team Mean Score / Agent | Team Parity (`team / solo`) |
|---|---:|---:|---:|
| `Claude Opus 5.5` | `13,967` | `1,958` | `0.140x` |
| `Gemini 4 Hydrogen` | `19,451` | `15,869` | **`0.816x`** |
| `Gemini Helium` | `29,826` | `23,981` | **`0.804x`** |
| `GPT-6.2 Sol` | `79,472` | `66,147` | **`0.832x`** |
| `Gemini 4 Neon` | `100,002` | `38,724` | `0.387x` |
| `GPT-6.2 Astra` | `2,643,558` | `267,742` | `0.101x` |
| `Claude Opus 5.6` | `4,017,902` | `368,284` | `0.092x` |

**Crucial distinction:** In raw wealth per agent, `Opus 5.6` teams (`368k/agent`) still produce **`23x` more than `Hydrogen`** (`15.9k/agent`) and **`5.6x` more than `Sol`** (`66.1k/agent`). High parity means a model retains its solo efficiency inside a group, NOT that it creates the richest city overall. However, `Opus 5.5` proves a low solo baseline alone does NOT guarantee high retention (`14.0k` solo -> `0.14x` parity).

### Second: Two Distinct Winning Coordination Styles

| Trait (mean across all `N >= 2` runs) | `Hydrogen` | `Helium` | `GPT-6.2 Sol` | All Other Models |
|---|---:|---:|---:|---:|
| Mean team parity | **`0.89x`** | **`0.85x`** | **`0.83x`** | `0.21x` |
| Share of runs strictly superlinear (`> 1.0x`) | **`36.1%`** | **`33.3%`** | **`16.7%`** | **`0.0%`** |
| Best prompt & team size parity | `1.43x` (`contrib` N=10) | `1.01x` (`contrib` N=3) | `0.99x` (`standard` N=10) | `0.50x` (`Neon` N=2) |
| Wakes per agent (out of 100 days) | `47.6` | **`97.9`** | **`30.6`** | `40.5` |
| Peer trade / total output | **`3.0%`** | **`3.4%`** | **`2.2%`** | `5.8%` |
| Duplicate work rate | `40.2%` | `34.1%` | **`2.5%`** | `20.2%` |
| Blocked action rate (awake) | `24.9%` | `27.5%` | **`9.0%`** | `18.3%` |
| Share of rules pruned/removed | `23.4%` | `30.3%` | **`46.4%`** | `23.3%` |
| Wealth Gini | `0.222` | **`0.163`** | `0.185` | `0.255` |

- **`GPT-6.2 Sol` ("Quiet Programmer"):** Writes big, clean rule scripts (`127.7` nodes), wakes rarely (`30.6/100`), prunes almost half its obsolete rules (`46.4%`), triggers almost zero duplicate work (`2.5%`) or collisions (`9.0%`), and keeps trading minimal (`2.2%`).
- **`Gemini 4 Hydrogen` ("Balanced Cooperative"):** Hits genuine `1.28x` (N=5), `1.43x` (N=10), and `1.04x` (N=20) superlinear scaling under the collaborative prompt, keeping trade overhead low (`3.0%`) and seats fairly balanced (`0.222` Gini) despite noisy `40.2%` duplicate claims.
- **`Gemini Helium` ("Hyper-Active Supervisor"):** Wakes virtually every day (`97.9/100`), keeps the lowest wealth Gini (`0.163`) and trade Gini (`0.137`) among the three winners, and prunes `30.3%` of rules to brute-force past `34.1%` duplicates.

---

## 3. Older vs. Newer Generations & Smaller vs. Bigger Models

### Generation Shifts (`N >= 2`, including `opus56-castle-n20-01`)

| Model | Runs | Score / Agent | Output Tokens / Agent | Rules / Agent | Rule Size (nodes) | Rules Pruned | Duplicate Rate | Hard-Coded Deadline Rules |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `Claude Opus 5.5` (standard) | 10 | `1,958` | `17,342` | `9.7` | `32.5` | `4.9%` | `28.7%` | **`0.0%`** |
| `Claude Opus 5.6` (standard) | 5 | **`356,455`** | `240,414` | `26.6` | `102.2` | **`51.8%`** | **`11.0%`** | **`5.1%`** |
| `GPT-6.1 Terra` (standard) | 8 | `5,174` | `23,015` | `22.7` | `30.8` | `24.9%` | `27.3%` | **`0.3%`** |
| `GPT-6.2 Astra` (standard) | 10 | `267,742` | `57,739` | `35.5` | `83.3` | `43.2%` | **`5.2%`** | **`11.8%`** |
| `GPT-6.2 Sol` (standard) | 12 | `66,147` | `103,510` | `16.5` | `127.7` | `46.4%` | `2.5%` | `1.9%` |
| `GPT-6.3 Astra` (contrib, N=10)* | 1 | **`3,500,226`** | `134,562` | `48.2` | `67.3` | **`64.3%`** | `18.6%` | **`19.3%`** |

*\*Single run (`contrib` prompt), shown for directional trend only.*

**Two clear generation laws emerge across BOTH labs (Anthropic and OpenAI):**
1. **Self-maintenance scales with capability:** Newer models prune `43% to 64%` of their own rules instead of letting dead code pile up (`5%` in `Opus 5.5`).
2. **Clock-gaming scales with capability:** Newer models are **orders of magnitude more likely to hard-code Day-90-to-101 deadline cutoffs** (`0.0% -> 5.1%` in Claude; `0.3% -> 11.8% -> 19.3%` in GPT).

### Smaller/Lighter Tier vs. Frontier/Heavy Tier (`N >= 2`)

| Trait | Light / Fast Tier (`n = 80`)* | Frontier / Heavy Tier (`n = 90`)* | Contrast |
|---|---:|---:|---|
| Mean raw score per agent | `14,369` | **`110,462`** | Heavy earns **`7.7x`** more raw wealth |
| Mean team parity (`team / solo`) | **`0.753x`** | `0.306x` | Light retains `2.5x` more of its solo score |
| Wakes per agent (of 100 days) | **`57.4`** | `38.5` | Light wakes `1.5x` more often |
| Code executed while asleep | `29.2%` | **`57.0%`** | Heavy delegates `2x` more to autopilot |
| Rule program size (nodes) | `40.7` | **`86.5`** | Heavy writes `2.1x` richer programs |
| Rules pruned / removed | `19.3%` | **`31.7%`** | Heavy cleans up `1.6x` more |
| Duplicate work rate | `34.4%` | **`15.9%`** | Heavy cuts duplicates in half |
| Peer trade / output | `3.1%` | `6.2%` | Heavy trades twice as much |
| Wealth Gini | `0.220` | `0.250` | Similar overall |
| Hard-coded deadline rules | **`0.2%`** | **`4.7%`** | Heavy games the clock **`23x`** more |

*\*Light/Fast: `Helium, Hydrogen, Fable 5.2, Inkling 2 Mini/Small`. Frontier/Heavy: `Opus 5.5/5.6, Neon, Astra 6.2/6.3, Sol, Terra`.*

---

## Methodological Limits
- Parity uses the mean solo score of the same model and prompt; `GPT-6.1 Terra` and both `Inkling` models have no solo runs, so they appear in raw-score and trait tables only.
- `GPT-6.3 Astra` has only 1 team run (`contrib`, N=10), and `Claude Opus 5.6` has 1 run per `N` (`standard`).
- Correlations show association, not causation.
