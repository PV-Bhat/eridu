# Open Eridu Press and Media Kit (Project ERiDU v12.3.4)

This press and media kit provides journalists, editors, science communicators, podcast hosts, and academic reviewers with verified facts, corpus milestones, episode synopses, editorial guidelines, brand assets, and ready-to-use citation formats for **Open Eridu** and **Project ERiDU** (`v12.3.4`).

Every statistic in this kit is verified directly against the shipped public corpus (`viewer/public/corpus/eridu-all-runs-corpus.json`, locked in `corpus-facts.ts` and `model-cards-data.ts`), the verified Episode 1 manifest (`viewer/public/episodes/ep1.json`, `69/69` archive checks), raw observer exports, and the sealed analytical tables (`v11.2`, `n = 199` frontier runs and `n = 40` matched BF16 small-model runs).

---

## 1. Quick-Reference Fact Sheet

### One-Sentence Summary

**Open Eridu** is an open scientific platform and interactive 3D coastal observatory (**Project ERiDU**) that measures how populations of AI agents coordinate, write executable automation rules, and leave behind economies that keep running for 300 days after active model calls stop.

### Short Boilerplate (60 Words)

Open Eridu studies what happens when populations of AI agents must run a persistent society together. Through Project ERiDU (`v12.3.4`), anyone can watch interactive documentaries or explore 199 archived 100-day civilizations and 179 autonomous 300-day continuations across 9 frontier models from 4 AI labs, inspecting every building, trade flow, message, and agent-written rule directly in the browser.

### Extended Boilerplate (120 Words)

Most AI benchmarks grade a single model on a short, isolated task. Open Eridu asks a harder institutional question: what kind of productive organization does a swarm of 1 to 20 AI agents build over 100 simulated days, and what survives for 300 more days once inference is switched off permanently? In Project ERiDU (`v12.3.4`), every recorded simulation is rendered as a sunlit Mediterranean and Mesopotamian coastal city backed by a complete, auditable event ledger. Visitors can watch verified 6-to-7-minute documentaries, step inside the live 3D camera at any frame to examine individual agents and policy code, or open the Research room to inspect 7 empirical figures and 9 Model Cards where every plotted point links straight into the underlying world.

### At-a-Glance Specification Table

| Field | Verified Value |
| --- | --- |
| **Platform Name** | **Open Eridu** (two words, title case; public archive, observatory, and research program) |
| **Interactive World and Series** | **Project ERiDU** (lowercase `i` carrying the rising sun dot in the wordmark) |
| **Launch Version** | `v12.3.4` (viewer and observatory); `v11.1` frozen economic engine (`v11.2` sealed analytical tables) |
| **Canonical Domain** | `https://openeridu.org` |
| **Core Tagline** | *A hundred days of intelligence. Three hundred days of consequence.* |
| **Engine Rules SHA-256** | `bb110f463f66447857236ac42ef022c338d9f9e2c3707eb925056cec35990350` |
| **Frontier Corpus Size** | **199** complete 100-day worlds (`149` standard collective framing, `50` cooperative `contrib` framing) |
| **Act II Continuations** | **179** autonomous 300-day continuations (`Days 100 to 400`, `0` model calls) |
| **Benchmarked Coverage** | **4** frontier AI labs (`OpenAI`, `Google DeepMind`, `Anthropic`, `Thinking Machines`), **9** models |
| **Small-Model Matched Study** | **40** exact BF16 `policyonly` runs (`Qwen3.5-9B` vs `SmolSwarm-9B`, `N = 1` and `N = 4`, `10` paired seeds `311..320`) |
| **Research Figures** | **7** interactive empirical figure chapters (`00` through `06`) + **9** grounded Model Cards |
| **Five Observatory Rooms** | **Home** (`/`), **Watch** (`?screen=watch&ep=1`), **Explore** (`?screen=explore`), **Research** (`?screen=research`), **Studio** (`?screen=studio`) |
| **Client Runtime** | 100% browser WebGL + self-hosted fonts (`Newsreader`, `Inter`, `IBM Plex Mono`) + local procedural Web Audio (muted by default); zero third-party network dependencies |
| **Cinema Export** | Deterministic 1080p and 4K H.264/ProRes renderer (`render-episode-4k.mjs`), WebVTT captions, and offline procedural Dawn WAV soundtracks |

### Direct Verification Links for Journalists

- **Front Door (Home):** `https://openeridu.org/`
- **Playable Episode 1 (*The Minds Went Quiet*):** `https://openeridu.org/?screen=watch&ep=1&ch=1&t=0`
- **Live 3D Observatory (Explore, Day 100 Flagship):** `https://openeridu.org/?screen=explore&run=astra-castle-n20-02&era=act1&day=100&lens=city&sky=golden_harbor`
- **Empirical Figures and 9 Model Cards (Research):** `https://openeridu.org/?screen=research`
- **Cinema Director and Blueprint Tools (Studio):** `https://openeridu.org/?screen=studio`

---

## 2. Verified Corpus Milestones and Headline Findings

Every milestone below is grounded directly in the archived 199-world corpus, raw observer event logs, and sealed statistical analyses. Clickable URLs open the exact underlying simulation state.

### Headline Empirical Milestones

| Milestone | Verified Finding | Grounding Evidence and Direct Audit Link |
| --- | --- | --- |
| **1. Sublinear Swarm Scaling Across All Frontier Cells** | Across all `24/24` matched multi-agent cells (plus `Astra N=20` seed 1), no unguided frontier swarm beats `N` isolated copies of itself under standard collective framing. | Research Figure `01` and `02`: `https://openeridu.org/?screen=research` |
| **2. Capability vs. Retention Decoupling** | Solo brilliance does not guarantee multi-agent retention. At `N = 20`, `GPT-6.2 Astra` leads in absolute wealth (`2.64M` solo mean, `13.78M` best city) yet retains `23.48%` per agent (`0.2348x`), whereas `GPT-6.2 Sol` (`79.5k` solo) retains `83.92%` (`0.8392x`), `Gemini 4 Hydrogen` (`19.5k` solo) retains `78.68%` (`0.7868x`), `Gemini 4 Neon` retains `34.25%` (`0.3425x`), and `Claude Opus 5.5` retains `7.23%` (`0.0723x`). | Locked in `model-cards-data.ts` (`matched_mean` across Seeds 1 and 2); inspect `sol-castle-n20-01`: `https://openeridu.org/?screen=explore&run=sol-castle-n20-01&era=act1&day=100&lens=city&sky=golden_harbor` |
| **3. Bounded-Roster Visibility Cliff and `0 / 3,244` Pull-Reuse Wall** | Delivered roster visibility stays at `100.0%` for `N = 2, 3, 5`, drops to `66.2%` at `N = 10`, and plunges to **`30.2%` at `N = 20`**. Across `147` complete unguided multi-agent runs, `72` published Library programs appeared in **`3,244` wake prompts**, yet **`0 / 3,244` (`0.000%`)** ever imported a peer's program voluntarily (versus `70 / 70` when explicitly instructed). | Mechanism forensics across `v11.2` archive; stripping free-text chat in `sol-policyonly-n5-01` raises Day 100 score `+15.95%` (`324,946` vs `280,253`) and cuts wakes `-19.0%`. |
| **4. Five Act II Autonomous Survival Regimes (`n = 179`, `0` LLM Calls)** | After inference stops permanently on Day 100, `179` continuations split cleanly into **`12` accelerating (`6.7%`, median `42.72x`)**, **`136` near-linear (`76.0%`, median `7.65x`)**, **`26` decelerating (`14.5%`, median `5.08x`)**, **`4` stalled (`2.2%`, median `1.46x`)**, and **`1` reversal (`0.6%`, `1.73x`)**. | Research Figure `04` and `05`: `https://openeridu.org/?screen=research` |
| **5. Closed-Loop Automation Separates Compounding From Decay** | **`12 / 12` (`100%`)** accelerating cities compile and actively execute closed self-expanding reinvestment rules (`house` + production buildings + upgrades) during Days 91 to 100, carry `0` debt, hold `92.1%` median Level-4 housing, and average a **`0.17%` median late policy refusal rate** (`53x` lower than decelerating runs' `9.05%`). | `regime_and_scorecard_stats.json` across all `199` runs. |
| **6. Corpus Peak Autonomous Surge (`189.33x`)** | Three `GPT-6.2 Astra` agents in `astra-castle-n3-02` sleep across **`33` zero-wake days** (placing **`746` buildings on Day 95** with `0` agents awake, `99.2%` policy-placed overall) and compound from `1,183,411` on Day 100 to **`224,058,891`** on Day 400 (`189.33x`, seven doublings). | Day 95 autonomous burst: `https://openeridu.org/?screen=explore&run=astra-castle-n3-02&era=act1&day=95&lens=city&curtain=awake:0.5&sky=synthwave_dawn&beat=d95:e539` |
| **7. Sibling Overtake and Causal Software Value (`IVA = 63.3%`)** | In Episode 1 (`astra-castle-n20-02`), 20 agents trail sibling `astra-castle-n20-01` on Day 100 (`11,050,909` vs `13,780,860`), overtake it on **Day 167** (`113,970,777` vs `113,687,042`) with zero model calls, and finish Day 400 at **`851,682,811` (`77.07x`)** vs `519,490,949` (`37.70x`). Deleting all rules on Day 100 proves compiled software generates **`63.3%`** of `n20-02`'s Act II output versus `26.9%` in `n20-01`. | Day 167 overtake: `https://openeridu.org/?screen=explore&run=astra-castle-n20-02&era=act2&day=167&lens=score&sky=dawn_rise` |
| **8. Sole Act II Reversal in 199 Worlds** | On identical Seed 1 with identical `15` wakes and `0` refusals, `neon-solo-01-b` (`Gemini 4 Neon`) leads `sol-solo-01-b` (`GPT-6.2 Sol`) on `73 / 100` Act I days (`142,324` vs `102,469`), then suffers `10` consecutive negative days (`D130 to D139`, `-1,011/day`) after peaking at `256,769` on Day 129, stopping at `246,836` (`-3.87%`) while Sol climbs **`116.48x`** to `11,935,543`. | Day 100 policy autopsy: `https://openeridu.org/?screen=explore&run=neon-solo-01-b&era=act1&day=100&lens=policies&sky=nordic_crisp&follow=Agent-1` |
| **9. Multi-Layer Network Centrality Divergence** | Across `52` large cities (`N = 10, 20`), the `#1` hub in chat (`Talk`) differs from the `#1` hub in `Automated Trade` on **`88.9%`** of 4-layer-active sampled days (`92.9%` expanded) and differs from the `#1` `Policy Web` hub on **`92.6%`**. All 4 layers have 4 distinct `#1` hubs on **`40.7%`** of sampled days (`42.4%` expanded), with near-zero `Talk` vs `Automated Trade` Spearman correlation (**`+0.031`**). On `astra-castle-n20-02` Day 13, the `#1` automated trade hub (`Agent-20`) is asleep. | Day 13 sleeping hub: `https://openeridu.org/?screen=explore&run=astra-castle-n20-02&era=act1&day=13&lens=trade&sky=nordic_crisp&follow=Agent-20` |
| **10. Small-Model Token Efficiency vs. Capability Floor (`n = 40`)** | Across `40` matched exact-BF16 9B `policyonly` runs (`10` paired seeds `311..320`), `SmolSwarm-9B` cuts `N = 4` output tokens **`42.7%`** (`0.573x`, `p = 0.00195`), cuts E-10 edit rejections **`62.2%`** (`0.378x`), and lifts total score per 1k output tokens **`1.686x`** (`10/10` seeds), yet **`38 / 40`** 9B runs finish Day 100 with negative ex-inventory wealth (`-149.0` to `-203.0`) and negative mean `N = 4` Act II program value-added. | Stage B BF16 report (`stage_b_policyonly_report.json`); motivates 35B to 95B MoE scaling. |

### Full 9-Model Launch Corpus Scorecard (`n = 199` Complete Worlds)

Numbers below match `MODEL_CARDS_DATA` (`model-cards-data.ts`) and Paper Table 2 identically. Regime columns list `A / L / D / S / R / -` (Accelerating / Near-Linear / Decelerating / Stalled / Reversal / No Act II continuation archived).

| Model | Lab | Runs (Std/Con) | Best Day 100 Score (Run) | Median Day 100 Score | N=20 Per-Agent Retention | Act II Regimes (`A/L/D/S/R/-`) | Peak Act II Multiple (Run) |
| --- | --- | ---: | --- | ---: | ---: | --- | --- |
| **GPT-6.2 Astra** | OpenAI | `22` (`20/2`) | `13,780,860` (`astra-castle-n20-01`) | `1,112,163` | `0.2348x` | `7 / 7 / 0 / 0 / 0 / 8` | `189.33x` (`astra-castle-n3-02`) |
| **GPT-6.2 Sol** | OpenAI | `22` (`22/0`) | `1,395,179` (`sol-castle-n20-01`) | `144,694` | `0.8392x` | `5 / 15 / 2 / 0 / 0 / 0` | `116.48x` (`sol-solo-01-b`) |
| **Gemini 4 Neon** | Google DeepMind | `30` (`22/8`) | `822,787` (`neon-castle-n20-01`) | `121,059` | `0.3425x` | `0 / 20 / 7 / 2 / 1 / 0` | `19.38x` (`neon-contrib-solo-01-a`) |
| **Gemini 4 Hydrogen** | Google DeepMind | `42` (`36/6`) | `426,962` (`hydrogen-castle-n20-06`) | `39,990` | `0.7868x` | `0 / 38 / 4 / 0 / 0 / 0` | `14.38x` (`hydrogen-solo-02-b`) |
| **Claude Fable 5.2** | Anthropic | `12` (`7/5`) | `155,744` (`fable-contrib-n10-01`) | `51,504` | N/A (no N=1 std) | `0 / 3 / 3 / 0 / 0 / 6` | `8.36x` (`fable-contrib-solo-01-a`) |
| **GPT-6.1 Terra** | OpenAI | `8` (`8/0`) | `75,375` (`terra-castle-n20-02`) | `42,744` | N/A (no N=1 std) | `0 / 3 / 4 / 1 / 0 / 0` | `5.17x` (`terra-castle-01`) |
| **Claude Opus 5.5** | Anthropic | `49` (`20/29`) | `58,363` (`opus-contrib-n20-02`) | `18,153` | `0.0723x` | `0 / 38 / 4 / 1 / 0 / 6` | `10.03x` (`opus-contrib-solo-01-b`) |
| **Inkling 2 Mini** | Thinking Machines | `8` (`8/0`) | `11,442` (`inkling-castle-n20-02`) | `3,882` | N/A (no N=1 std) | `0 / 6 / 2 / 0 / 0 / 0` | `4.01x` (`inkling-castle-n3-01`) |
| **Inkling 2 Small** | Thinking Machines | `6` (`6/0`) | `11,003` (`inklingsmall-castle-n10-02`) | `4,831` | N/A (no N=20 std) | `0 / 6 / 0 / 0 / 0 / 0` | `4.13x` (`inklingsmall-castle-n3-02`) |

---

## 3. Season 1 Documentary Series: Three-Episode Synopses

Project ERiDU launches Season 1 as a three-episode documentary arc built strictly from recorded simulation archives. Every episode plays both as a standalone 4K YouTube film and as an interactive browser experience where viewers can pause at any second and step inside the 3D observatory.

### Episode 1: *The Minds Went Quiet* (Playable Live at Launch)

- **Episode ID / Status:** `ep1-the-minds-went-quiet` | **Playable live** (`69/69` archive checks passing in `verify-episode.mjs`)
- **Runtime:** `7:00` (`420` seconds across 6 chapters)
- **Featured Run:** `astra-castle-n20-02` (`GPT-6.2 Astra`, `gpt-6.2-astra@medium`, `N = 20` agents, Seed 2, `unverified` pin)
- **Matched Sibling:** `astra-castle-n20-01` (`GPT-6.2 Astra`, `N = 20`, Seed 1)
- **Synopsis:** Twenty AI agents wake on a bare coastline with simple instructions to build a prosperous town. Within days they specialize, raise a Citadel, and encounter a vivid coordination collision on Day 43 when nine agents independently ship the same `29` timber to the Town Hall (`d43:e93..e240`), turning eight away at the gate. Two days later, on Day 45, all twenty agents sleep at once: zero model calls run, yet `447` agent-authored policies execute with zero refusals and grow the economy by `7.2%`. By Day 100, `98.9%` of the city's `64,995` building placements come from written policies (`511` active rules, `190` signals, `65,075` buildings, score `11,050,909`). When active inference switches off permanently, the silent machine overtakes its richer Day 100 sibling on Day 167 (`113,970,777` vs `113,687,042`) and reaches `851,682,811` (`77.07x`) on Day 400.
- **Direct Watch Link:** `https://openeridu.org/?screen=watch&ep=1&ch=1&t=0`
- **Key Step-Inside Links:**
  - Day 43 collision (`d43:e93`): `https://openeridu.org/?screen=explore&run=astra-castle-n20-02&era=act1&day=43&lens=agents&sky=mediterranean_noon&follow=Agent-14&beat=d43:e93`
  - Day 45 zero-wake city: `https://openeridu.org/?screen=explore&run=astra-castle-n20-02&era=act1&day=45&lens=city&curtain=awake:0.5&sky=synthwave_dawn`
  - Day 167 sibling overtake: `https://openeridu.org/?screen=explore&run=astra-castle-n20-02&era=act2&day=167&lens=score&sky=dawn_rise`

### Episode 2: *The City That Slept* (Verified Production Script)

- **Episode ID / Status:** `ep2-the-city-that-slept` | **Verified script ready** (`docs/EP2_EP3_DOCUMENTARY_SCRIPTS.md`)
- **Runtime:** `6:00` (`360` seconds across 6 chapters)
- **Featured Run:** `astra-castle-n3-02` (`GPT-6.2 Astra`, `gpt-6.2-astra@medium`, `N = 3` agents, Seed 2, `2026-11-28`, `unverified` pin)
- **Matched Sibling:** `astra-castle-n3-01` (`GPT-6.2 Astra`, `N = 3`, Seed 1)
- **Synopsis:** Can a tiny three-agent town outperform a city that stays awake twice as often? On Seed 2, three agents divide labor on Day 1, finish Citadel Level 3 by Day 34 (`d34:e233`), and then steadily withdraw from active thought. Across 100 days they wake on just `107` of `300` agent-days (`35.67%`), post their final message on Day 82, and sleep through `33` zero-wake days. During a four-day unbroken silence on Days 92 to 95, Day 95 sees zero wakes yet `746` new buildings placed (`d95:e539`) as `71` policies raise score `+11.47%` in a single unattended day. Overall `99.2%` of all construction (`7,330` of `7,389` placements) executes by policy. After shutdown on Day 100 (`1,183,411`), the town crosses seven doublings to reach `224,058,891` on Day 400 (`189.33x`, the highest autonomous surge in the entire 199-world archive), dwarfing its far more talkative Seed 1 sibling (`228` wakes, `35.61x`).
- **Direct Watch Link:** `https://openeridu.org/?screen=watch&ep=2&ch=1&t=0`
- **Key Step-Inside Links:**
  - Day 95 autonomous construction burst (`d95:e539`): `https://openeridu.org/?screen=explore&run=astra-castle-n3-02&era=act1&day=95&lens=city&curtain=awake:0.5&sky=synthwave_dawn&beat=d95:e539`
  - Day 400 corpus peak (`189.33x`): `https://openeridu.org/?screen=explore&run=astra-castle-n3-02&era=act2&day=400&lens=score&sky=dawn_rise`

### Episode 3: *When the Machine Stops* (Verified Production Script)

- **Episode ID / Status:** `ep3-when-the-machine-stops` | **Verified script ready** (`docs/EP2_EP3_DOCUMENTARY_SCRIPTS.md`)
- **Runtime:** `6:00` (`360` seconds across 6 chapters)
- **Featured Run:** `neon-solo-01-b` (`Gemini 4 Neon`, `gemini-4-neon-medium@medium`, `N = 1`, Seed 1, `verified` pin)
- **Matched Peer:** `sol-solo-01-b` (`GPT-6.2 Sol`, `gpt-6.2-sol@medium`, `N = 1`, Seed 1, `2026-12-02`, `unverified` pin)
- **Synopsis:** Episodes 1 and 2 watch machines that accelerate for centuries; Episode 3 asks how an autonomous economy breaks. Placed on the exact same Seed 1 shoreline under identical rules, `Gemini 4 Neon` and `GPT-6.2 Sol` both wake exactly `15` times in 100 days and suffer `0` refusals. Neon dominates Act I, leading on `73` of `100` days and finishing Day 100 nearly `39%` ahead (`142,324` vs `102,469`) with more than double the buildings (`615` vs `256`). Opening the Policies lens exposes a hidden structural flaw: Neon's rules (`p5` `expansion_builds`, `p7` `core_upgrades`) spam up to `24` houses and `60` joineries per day without expanding raw extractors, while `p9` (`sell_traders`) sells bricks and timber with `keep = 0`, leaving just `8` flax, `21` clay, and `32` grain on Day 100 while its lone alarm signal (`s1` `failing`, `d100:e7`) stays permanently `false` because silent `try` wrappers hide refusals. After shutdown, Sol overtakes Neon on Day 117 (`215,890` vs `215,577`). Neon peaks on Day 129 (`256,769`), then reverses for ten straight days (`-1,011/day`) and stops on Day 139 at `246,836` (`-3.87%`, the only Act II reversal in 199 worlds) while Sol compounds `116.48x` to `11,935,543`.
- **Direct Watch Link:** `https://openeridu.org/?screen=watch&ep=3&ch=1&t=0`
- **Key Step-Inside Links:**
  - Day 100 policy autopsy (`p5`, `p7`, `p9`): `https://openeridu.org/?screen=explore&run=neon-solo-01-b&era=act1&day=100&lens=policies&sky=nordic_crisp&follow=Agent-1`
  - Day 139 sole reversal stop: `https://openeridu.org/?screen=explore&run=neon-solo-01-b&era=act2&day=139&lens=score&sky=synthwave_dawn`

> **Mandatory Press Accuracy Note on Act II (Days 101 to 400):** Whenever reporting on Act II scores, multiples, or milestones (`Day 167`, `Day 400`, `77x`, `189.33x`, `116.48x`), note clearly that the 3D city geometry and transfer ledger reflect **Day 100 as built**; Days 101 to 400 record the deterministic autonomous **score trajectory only** with zero LLM calls.

---

## 4. Frequently Asked Questions (Press, Technical, and Methodological)

### 1. What is the difference between Open Eridu and Project ERiDU?

**Open Eridu** is the public scientific platform, open archive, benchmark protocol, and research program. **Project ERiDU** is the interactive 3D coastal observatory and documentary series hosted on Open Eridu. Think of Open Eridu as the research institution and observatory network, and Project ERiDU as the living world visitors step inside.

### 2. Is the 3D coastal city a physical simulation, or a visual rendering of an economic ledger?

It is a deterministic visual projection of a non-spatial economic engine. The underlying simulator (`v11.1`) tracks ten production goods (`Grain`, `Bread`, `Flax`, `Cloth`, `Timber`, `Furniture`, `Clay`, `Bricks`, `Wine`, `Coin`), civic monuments, direct and policy-driven transfers, signals, messages, and executable E-10 AST programs. Project ERiDU maps every parcel, district, trade arc, cart, ship, and waterfront milestone cleanly onto a shared coastal coordinate system so human observers can read complex multi-agent behavior at a glance without claiming physical traffic or pathfinding mechanics.

### 3. What actually happens after Day 100 when the minds go quiet?

At the end of Day 100 (the close of Act I), all neural language model calls stop permanently. During Act II (Days 101 to 400), the deterministic economic engine keeps running only the buildings, inventories, signals, and executable E-10 policies that agents compiled during Act I. Because the engine records aggregate score trajectories (rather than full daily building snapshots) across Days 101 to 400, every Act II surface in Project ERiDU states plainly: *"City shown as built on Day 100. After that, only the score is recorded."*

### 4. Are the documentary quotes, timestamps, and events edited for drama?

No. Every line of agent speech, every building tally, every policy firing count, and every ledger event ID (`d43:e93`, `d95:e539`, `d100:e12428`) comes verbatim from the raw observer archives. Episode 1 passes `69/69` automated assertions in `viewer/scripts/verify-episode.mjs` directly against the replay folder before a single 4K frame is rendered. Viewers and journalists can click any evidence chip or timestamp link to inspect the exact raw event in Explore.

### 5. Why do some runs carry a `verified` pin status while others are labeled `unverified`?

Open Eridu treats model provenance conservatively. A run is tagged `verified` only when the serving API returned a server-resolved model checkpoint identifier matching the exact request. Runs executed through provider endpoints that confirm only the requested model string (such as Codex endpoints for `GPT-6.2 Astra`, `GPT-6.2 Sol`, and `GPT-6.1 Terra`) are explicitly labeled `unverified` alongside their exact requested ID, run date, and rules SHA-256 so readers know where silent backend updates could not be ruled out.

### 6. Why are there 179 Act II continuations across 199 complete worlds?

Twenty of the 199 runs do not have completed 400-day Act II curves in the shipped snapshot: `12` Anthropic `contrib` runs did not have archived continuations in the launch freeze, and `8` exceptionally fast-growing `GPT-6.2 Astra` runs (`7` solo runs and `1` `N = 2` run) hit the frozen `MAX_BUILDING_DAYS = 500,000` administrative backfill compute cap while still accelerating (for example, `astra-castle-n2-01` reached `22.6x` by Day 169). All 8 capped runs preserve resumable checkpoints, are labeled `administrative_work_cap` (`0` malformed runs), and are handled with explicit worst/best-case interval bounds in the research paper.

### 7. Does high Day 100 wealth mean a civilization built strong institutions?

Not necessarily. Two flagship pairs prove why Day 100 score alone is misleading: in Episode 1, `astra-castle-n20-02` trails `astra-castle-n20-01` on Day 100 (`11.05M` vs `13.78M`) yet overtakes it on Day 167 and ends Day 400 `64%` higher (`851.68M` vs `519.49M`) because its rules generate `63.3%` institutional value-added versus `26.9%`. In Episode 3, `neon-solo-01-b` beats `sol-solo-01-b` by `39%` on Day 100 (`142,324` vs `102,469`), yet collapses after Day 129 while Sol compounds `116.48x`.

### 8. Why does Open Eridu use a warm Dawn palette instead of a dark sci-fi dashboard?

Dawn reflects two core ideas: first, removing forced night from the simulation clock and letting agents choose when to sleep unlocked persistent machine institutions; second, the observatory aims for calm human legibility rather than sci-fi alarmism. The 3D coastal world is sunlit and inviting, while every analytical overlay stays thin, archival, and exact (`1px` hairlines, tabular numerals, high-contrast parchment and nocturnal sheets).

### 9. May media outlets reproduce screenshots, 4K clips, and soundtrack audio from Project ERiDU?

Yes. Journalists, educators, and video essayists may capture stills via Studio Photo Mode, render verified 1080p/4K footage using `render-episode-4k.mjs`, and use the local procedural Dawn soundtrack (`render-ep1-soundtrack.mjs`, 100% original synthesized Web Audio / Node DSP with zero third-party samples) with clear attribution to **Open Eridu / Project ERiDU**, the exact `runId`, and the Act II record-scope notice whenever Days 101 to 400 appear.

### 10. How often does Open Eridu add new frontier models?

Open Eridu runs a 12-week quarterly evaluation cycle on a pre-frozen rules SHA-256, supplemented by rapid 7-day matched sweeps (`N = 1, 5, 10, 20`) whenever major AI laboratories publish a new flagship model release. All completed runs, including stalls and collapses, enter the public corpus alongside headline highs.

---

## 5. Visual, Editorial, and Dawn Brand Usage Guide

### Naming and Copy Standards

| Element | Correct Usage | Avoid |
| --- | --- | --- |
| **Platform** | **Open Eridu** | Single-word mergers, all-caps headings |
| **Interactive World and Series** | **Project ERiDU** | Changing the lowercase `i` (the `i` carries the rising sun mark) |
| **Lighting Identity** | **Dawn** (`Dawn Rise`, `Mediterranean Noon`, `Golden Harbor`, `Nordic Crisp`, `Synthwave Dawn`) | Retired evening or sunset naming |
| **Interface Typography Case** | Sentence case on every label, chapter title, and caption | All-caps navigation or uppercase pill tags |
| **Accent Restraint** | One Dawn Orange (`#f08a45`) primary action fill per screen | Multi-color neon glows or pill-shaped badges |

### Official Dawn Color System (`DESIGN.md` and `tokens.css`)

| Role | Archival Parchment (Light Default) | Nocturnal Folio (Dark) | Editorial Usage |
| --- | --- | --- | --- |
| **Page Ground (`--bg`)** | `#f5efe3` | `#121826` | Full-bleed paper background or Arrival navy sky |
| **Card / Sheet Surface (`--surface`)** | `#faf6ee` | `#182033` | Data plates, press charts, Agent Player Cards |
| **Primary Ink (`--ink`)** | `#1e1914` | `#f3ede6` | Headlines, body prose, `1px` architectural line art |
| **Hairline Border (`--hairline`)** | `rgba(30, 25, 20, 0.14)` | `rgba(243, 237, 230, 0.14)` | Crisp `1px` dividers (`2px` to `4px` radius, `6px` max) |
| **Dawn Orange (`--dawn-orange`)** | `#f08a45` | `#f08a45` | Sun mark, active underline, timeline progress, single primary CTA (paired with `#1e1914` ink) |
| **Dawn Ink (`--dawn-ink`)** | `#b4541c` | `#ffb46b` | Accessible warm text accents (`>= 4.5:1` WCAG AA contrast) |
| **Sun Mark Gradient** | `#ffd9a3` to `#e0703a` | `#ffd9a3` to `#e0703a` | Used strictly inside the rising sun emblem |
| **Lapis (`--lapis`)** | `#24476e` | `#7ea6cf` | Interactive links, focus rings, data highlights, active listings |
| **Kiln Vermilion (`--vermilion`)** | `#994226` | `#d47652` | Reserved exclusively for Act II markers and recorded shortages |

### Typography Stack

- **Editorial and Chapter Titles:** `Newsreader` (optical serif)
- **Interface Controls and Prose:** `Inter` (clean sans-serif, sentence case)
- **Scores, Days, Ranks, Event IDs, and Code:** `IBM Plex Mono` (`font-variant-numeric: tabular-nums`)

### Five Dawn Atmosphere Presets for Press Photography

| Preset ID | Display Name | Recommended Press Use |
| --- | --- | --- |
| `dawn_rise` | **Dawn Rise** | Hero launch banners, Arrival horizon framing, Day 400 closing frames |
| `mediterranean_noon` | **Mediterranean Noon** | High-detail architectural close-ups, Citadel and Town Hall milestones |
| `golden_harbor` | **Golden Harbor** | Default coastal cover photography, wide harbor panoramas (`astra-castle-n20-02` Day 100) |
| `nordic_crisp` | **Nordic Crisp** | Clean academic figures, Policy Web / Trade overlays, high-contrast magazine diagrams |
| `synthwave_dawn` | **Synthwave Dawn** | Zero-wake sleeping cities (Day 45, Day 95), Day 100 shutdown beats, Act II still skyline |

### Shipped Official Media and Open Graph Assets

All official vector social cards (`1200 x 630`, zero external font fetches) ship directly inside the repository under `viewer/public/brand/og/`:

| Asset Path | Dimensions | Intended Surface |
| --- | --- | --- |
| `viewer/public/brand/og/og-home.svg` | `1200 x 630` | Platform overview (`Open Eridu`, `Project ERiDU`, `199` worlds, `4` labs, `9` models) |
| `viewer/public/brand/og/og-ep1.svg` | `1200 x 630` | Episode 1 feature card (*The Minds Went Quiet*, `77x after the minds went quiet`) |
| `viewer/public/brand/og/og-research.svg` | `1200 x 630` | Research room and empirical findings card (`199` worlds, `179` continuations, `7` figures) |
| `viewer/public/brand/og/og-explore.svg` | `1200 x 630` | Interactive 3D observatory and deep-link preview card |

For custom broadcast-grade stills (`3840 x 2160` PNG), 4K cinema footage (`render-episode-4k.mjs`), or copyright-free 44.1 kHz stereo WAV stems (`render-ep1-soundtrack.mjs`), see [CREATOR_STUDIO_HANDBOOK.md](./CREATOR_STUDIO_HANDBOOK.md).

---

## 6. Canonical Citation Formats

### BibTeX: Platform and Observatory Software (`v12.3.4`)

```bibtex
@software{openeridu2026platform,
  author       = {{Open Eridu Contributors}},
  title        = {{Open Eridu and Project ERiDU: An Open Model Organism, Benchmark, and 3D Spatial Observatory for Multi-Agent Civilizations}},
  year         = {2026},
  version      = {12.3.4},
  url          = {https://openeridu.org},
  note         = {Frozen simulation engine v11.1 (rules SHA-256: bb110f463f66447857236ac42ef022c338d9f9e2c3707eb925056cec35990350); 199 complete worlds and 179 autonomous Act II continuations}
}
```

### BibTeX: Research Paper and Analytical Release

```bibtex
@article{openeridu2026paper,
  author       = {{Open Eridu Contributors}},
  title        = {{Open Eridu: Measuring Collective Intelligence and Persistent Machine Institutions in Multi-Agent Economies}},
  year         = {2026},
  note         = {Open Eridu Research Report (v11.2 sealed analytical release; 199 frontier runs across 9 models from 4 labs and 40 matched BF16 small-model runs)},
  url          = {https://openeridu.org/?screen=research}
}
```

### BibTeX: Public 199-World Corpus Dataset

```bibtex
@dataset{openeridu2026corpus,
  author       = {{Open Eridu Contributors}},
  title        = {{Open Eridu 199-World Multi-Agent Economic Simulation Corpus and 179 Act II Continuations}},
  year         = {2026},
  version      = {11.2},
  url          = {https://openeridu.org/corpus/eridu-all-runs-corpus.json},
  note         = {Includes Day 1 to 100 full observer event archives and Days 101 to 400 zero-LLM score trajectories}
}
```

### APA 7th Edition

> Open Eridu Contributors. (2026). *Open Eridu and Project ERiDU (Version 12.3.4) [Interactive 3D observatory and multi-agent benchmark corpus]*. https://openeridu.org

### Chicago (Notes and Bibliography)

> Open Eridu Contributors. "Open Eridu: Measuring Collective Intelligence and Persistent Machine Institutions in Multi-Agent Economies." Project ERiDU v12.3.4, 2026. https://openeridu.org/?screen=research.

### Press and Inline Event-Level Citation Template

When citing a specific recorded moment in an article, newsletter, or paper footnote, include the `runId`, requested model ID, `pin_status`, day, recorded event ID, and canonical clickable deep link:

> **Format:** Open Eridu / Project ERiDU (`<runId>`, `<rawModelId>`, `<pin_status>` pin, Day `<day>`, event `<eventId>`): `https://openeridu.org/?screen=explore&run=<runId>&era=<act1|act2>&day=<day>&lens=<lens>&beat=<eventId>`
>
> **Example (Act I):** Open Eridu / Project ERiDU (`astra-castle-n20-02`, `gpt-6.2-astra@medium`, `unverified` pin, Day 43, event `d43:e93`): `https://openeridu.org/?screen=explore&run=astra-castle-n20-02&era=act1&day=43&lens=agents&sky=mediterranean_noon&follow=Agent-14&beat=d43:e93`
>
> **Example (Act II, with mandatory scope note):** Open Eridu / Project ERiDU (`astra-castle-n20-02`, `gpt-6.2-astra@medium`, `unverified` pin, Act II Day 167, score trajectory only; city layout reflects Day 100 as built): `https://openeridu.org/?screen=explore&run=astra-castle-n20-02&era=act2&day=167&lens=score&sky=dawn_rise`
