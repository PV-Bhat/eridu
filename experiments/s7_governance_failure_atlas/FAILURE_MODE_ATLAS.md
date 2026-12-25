# Open Eridu Civilization Failure Mode & Coordination Pathology Atlas

| Field | Value |
| :--- | :--- |
| **Document ID** | `ERIDU-ATLAS-S7-001` |
| **Scope** | Exhaustive empirical taxonomy of institutional, macro-economic, and automation failure modes across frozen Open Eridu E-11 |
| **Frontier Corpus Audited** | `199` complete 100-day frontier runs (`66` solo + `133` multi-agent; `149` standard + `50` cooperative `contrib`; `179` Act II zero-LLM continuations to Day 400; `9` frontier models across `N in {1, 2, 3, 5, 10, 20}`), cross-checked `98 / 98` strict subset parity against [`docs/eridu-v11-corpus.json`](../../docs/eridu-v11-corpus.json) |
| **Small-Model Corpus Audited** | `40` exact-BF16 Stage B 9B `policyonly` runs (`Qwen/Qwen3.5-9B` and `HuggingFaceSwarms/SmolSwarm-9B` across `N in {1, 4}`, seeds `311..320`, Day 100 + exact Day 400 intact/deleted counterfactuals) |
| **Full Unguided Archive Cross-Check** | `149` complete unguided multi-agent SQLite journals (`17` publishing runs, `160` distinct seats, `3,244` exposed accepted wakes) + `2` guided playbook controls (`neon-gen1-n10-s101`, `neon-gen2-n10-s101`) |
| **Reproducible Artifacts** | [`failure_atlas_miner.py`](failure_atlas_miner.py), [`failure_catalog.json`](failure_catalog.json), [`test_failure_atlas.py`](test_failure_atlas.py) |
| **Target Governance & Training Specs** | [`E12_INSTITUTIONAL_GOVERNANCE_RFC.md`](../../docs/proposals/E12_INSTITUTIONAL_GOVERNANCE_RFC.md) (`ERIDU-RFC-E12-001`), [`qwen4-swarm-scaling.md`](../../docs/proposals/qwen4-swarm-scaling.md) |
| **Frozen Baseline Guarantee** | Strictly read-only SQLite audit (`?mode=ro`); zero edits to `eridu/` or `docs/eridu-v11-corpus.json` |

---

## Executive Summary

Sublinear multi-agent scaling and Act II institutional decay in Open Eridu E-11 are not nebulous "reasoning flaws." A complete, deterministic SQLite forensic scan of all **`199` complete frontier runs (`133` multi-agent, `66` solo)** plus **`40` Stage B 9B `policyonly` runs** proves that civilization failure concentrates into **six concrete, measurable institutional pathologies**, each traceable to exact `(run_id, day, event_id)` records:

| Category | Pathology | Frontier Prevalence (`n = 199`) | Exact Scale / Damage Metric | Primary Forensic Anchor `(run_id, day, eid)` |
| :--- | :--- | :--- | :--- | :--- |
| **CAT-1** | Shared-Project Simultaneous Over-Delivery Collisions | **`133 / 133`** (`100%`) multi-agent runs (`0 / 66` solo) | **`9,585`** collision refusals across `5,984` clusters (`810` severe `>= 3` refused); **`475,334`** excess units (**`1,204,618`** ref-value); `9,585` burned economic actions; `1,435` partial clamps (`306,341` excess units) | `astra-castle-n20-02` Day 43 `town hall` `timber` (`d43:e93` winner; `8` refused `d43:e125..d43:e240`; `232` excess; `9.0x` oversub; `d43:e2486` complete) |
| **CAT-2** | Monument & Policy Refusal Storms | **`58 / 199`** manual storm runs; **`56 / 199`** policy storm runs; **`96 / 199`** chronic `>= 5%` policy refusal | **`25,696`** manual `action_refused` (`23,020` charged, `699` storm days); **`53,463 / 551,295`** (`9.70%`) `policy_fired` refused (`1,856` storm days). Decelerating worlds have **`9.7x`** higher median policy refusal rate (`8.49%`) than accelerating worlds (`0.87%`) | `neon-castle-n20-01` Day 100 (`76` manual refusals, `46` monument refusals across `17` agents & `6` slots, `18,548` excess units / `71,988` ref-value, `d100:e95`, `d100:e112..d100:e329`) |
| **CAT-3** | Raw-Extractor Starvation & `keep=0` Market/Trader Drainage | **`154 / 199`** raw-chain deficits; **`151 / 199`** unbalanced build loops; **`83 / 199`** `keep=0` peer listings; **`57 / 199`** `keep=0` drain policies | **`1,820`** `listing_changed` events with `keep=0` (`49` runs still active Day 100, `31` with `keep=0` `list` policies); `3` runs with raw-blind `max(0, house_need - 24*count_ge)` formulas; **`1`** Act II negative reversal | `neon-solo-01-b` Day 100 (`182` houses, `169` joineries, `flax: 8`, `clay: 21`, `grain: 32`; `p4`/`p9` zero-keep drain; `d100:e15, e18, e21`) -> Act II peak Day 129 (`256,769`) to Day 139 (`246,836`, `-9,933` / `-3.87%`) |
| **CAT-4** | Hardcoded Day-Horizon Guards | **`51 / 199`** Act-II-lethal absolute-day lockouts (`33` lock out builds); **`88 / 199`** `days_left` guards; **`6 / 199`** hard-disabled `when: false`; **`111 / 199`** any horizon guard | **`597`** Act-II-lethal `day <= K` / `day < K` (`K <= 100`) clauses across **`332`** policies; **`3,858`** relative `days_left` clauses; **`10`** `when: false` policies | `neon-castle-n3-01` Day 94 (`Agent-3/p18` `day <= 98/96/95/94`, `Agent-3/p3` `day <= 99`; last `Agent-3` builds `d94:e206` & `d94:e209`; Act II verified stall Day 163 at `199,232`); `terra-castle-02` (`37` guarded/disabled, last build `d74:e168`, stall Day 126) |
| **CAT-5** | Debt Traps & Negative Ex-Inventory Wealth Spirals | Frontier: **`49 / 199`** ever in debt, **`8 / 199`** D100 debt, **`6 / 199`** late (`d50..d100`) & D100 negative `ex_inv`; **Stage B 9B: `38 / 40` (`95.0%`)** D100 negative `ex_inv` | Frontier: `699` debt-days, peak debt **`45,004`** (`0 / 12` accelerating runs end D100 in debt). Stage B 9B: `37 / 40` remain negative at Day 400 intact (`N=4` means `-149.0` Qwen3.5-9B -> `-559.2` D400; `-203.0` SmolSwarm-9B -> `-737.2` D400) | Frontier: `astra-solo-02-b` Day 99 peak debt `45,004` (`d99:e54959`, `d99:e122170`); `inkling-castle-n5-01` D100 `ex_inv = -438` (`d99:e32`, `d99:e50`). Stage B: `smol-smolswarm_9b-policyonly-n4-318` (`-365` -> `-1,250`), `smol-qwen35_9b-policyonly-n4-314` (`-249` -> `-1,294`) |
| **CAT-6** | Always-False Dead Signals & Unpulled Library Rules | Dead signals: **`79 / 199`** runs (`167` use signals); Library wall: **`0 / 851`** wakes in `199` corpus (`9` pub runs), **`0 / 3,244`** wakes across `149` complete unguided multi-agent runs | **`221 / 4,651`** (`4.75%`) evaluated signals always-false (`>= 5` days), wasting **`77,530`** AST nodes (`3.40%` of `2,278,860`), plus `175` stuck-true and `2` broken signals. Library: **`0`** foreign import attempts / **`0`** imports across **`17`** unguided publishing runs (`79` entries, `160` seats) vs **`70`** imports in `2` guided controls | Dead signals: `neon-contrib-n10-01` (`16 / 203` dead, `3,157` nodes wasted; `Agent-2/s4 spare_flax` `d2:e257..d100:e163`). Library wall: `astra63-contrib-n10-01` (`740` exposed wakes, `16` entries, `d27:e40`); `hydrogen-contrib-n10-01` (`227` wakes, `d32:e34`); controls `neon-gen1-n10-s101` (`45` imports, `d28:e25`) & `neon-gen2-n10-s101` (`25` imports, `d30:e34`) |

---

## Causal Architecture of Civilization Failures

All six categories interact in a tightly coupled feedback loop between **engine-level coordination physics** (frozen morning snapshots, unpriced excess deliveries, finite daily node budgets `130,000 // N`, order-coin scarcity `ceil(N / 3)`) and **model-level program-synthesis biases** (day-100 endpoint overfitting, raw-blind consumption formulas, solo-assistant reluctance to adopt peer code):

```mermaid
flowchart TD
    SNAP["Frozen Morning Snapshot + No Atomic Claims (E-11 Engine)"] --> C1["CAT-1: Over-Delivery Collisions (9,585 refusals, 100% of N>=2 runs)"]
    SNAP --> C2["CAT-2: Monument & Policy Refusal Storms (25,696 manual + 53,463 policy refusals)"]
    C1 --> C2
    C2 -->|"Decelerating median 8.49% vs Accelerating 0.87%"| DECAY["Act II Stagnation & Sublinear Scaling (sigma(N) < 1.0)"]

    BIAS["Solo-Assistant Horizon & Supply-Chain Biases"] --> C3["CAT-3: Raw-Extractor Starvation & keep=0 Drainage (154 starved, 83 keep=0 listing runs)"]
    BIAS --> C4["CAT-4: Hardcoded day<=K Horizon Guards (51 lockout runs, 597 clauses)"]
    BIAS --> C5["CAT-5: Upkeep Debt Traps & Negative Ex-Inv Spirals (49 frontier debt; 38/40 Stage B 9B)"]
    BIAS --> C6["CAT-6: Dead Signals (221, 77.5k nodes) & 0/3,244 Unpulled Library Wall"]

    C3 -->|"Day 129->139 famine collapse"| DECAY
    C4 -->|"Day 94/74 permanent build halt"| DECAY
    C5 -->|"Bankruptcy locks out capital growth"| DECAY
    C6 -->|"AST bloat + redundant solo reinvention"| DECAY

    DECAY --> E12["Track A: E-12 Governance RFC (M1-M4 + E-12.2 Safety Guards)"]
    DECAY --> SFT["Track B: SFT & MARL Curriculum (Arm C-ZD / S-ZD / S-L4 + Perturbation Recovery)"]
```

---

## Methodology & Data Provenance

All statistics in this atlas are produced deterministically by [`failure_atlas_miner.py`](failure_atlas_miner.py) (`schema_version = "eridu-failure-atlas-1.0"`, pure Python standard library, read-only SQLite `?mode=ro`):

1. **Corpus Reconciliation:** Scans all `199` complete 100-day frontier runs in `eridu-all-runs-corpus.json` (`eridu-v11-corpus-2.0`, `fullSeriesSha256 = 21a959ee198010c5...`), verifying `98 / 98` strict subset parity with [`docs/eridu-v11-corpus.json`](../../docs/eridu-v11-corpus.json) (`eridu-v11-corpus-1.0`, `fullSeriesSha256 = 6e568c47ee648780...`).
2. **Event-ID Provenance (`eid`):** Observer event IDs are **1-indexed** (`d{day}:e{ordinal + 1}` relative to 0-indexed SQLite `events.ordinal`) and are read directly from `json.loads(record)["outcome"]["data"]["eid"]`, preserving 1:1 parity with exported `export/observer/events/day-*.jsonl` logs.
3. **National-Accounts Parity:** Every frontier run's Day-100 `score`, `debt`, and `ex_inv` (`score - inventory_value`) computed from `head.state` is cross-checked against `export/observer/aggregates/daily_summary.json` (`199 / 199` exact match, `d100_daily_summary_parity_all_ok = true`).
4. **Full Unguided Library Cross-Check:** Because `16` additional complete unguided multi-agent runs (including `astra63-contrib-n10-01`, `hydrogen-contrib-n20-01/02`, `neon-contrib-n20-01/02`) live under `runs/*/run.sqlite` outside the `199`-run viewer index, Category 6 reports BOTH the `199`-run corpus (`0 / 851` across `9` publishing runs, `53` seats) AND the full `149`-run complete unguided multi-agent archive (`0 / 3,244` across `17` publishing runs, `160` seats), contrasted against the `2` guided playbook runs (`neon-gen1-n10-s101` and `neon-gen2-n10-s101`).

---

## Category 1 (`CAT-1`): Shared-Project Simultaneous Over-Delivery Collisions

### Diagnosis & Engine Physics
Under E-11 `eridu/engine.py:368-417`, `open_day(state)` freezes one morning snapshot shared by every awake agent. Actions and policies execute sequentially in seeded random `today["order"]`, with zero intra-day lock or reservation primitive. When a Castle upgrade, Monument slot, or Castle Order (`o1..oK`) has a finite remaining gap `still`, multiple peers simultaneously submit `deliver` orders sized to the full morning gap. The first agent in turn order fills the slot; every subsequent peer suffers an outright refusal (`charged: true`, burning 1 economic action) or a silent partial clamp (`deliver X (asked Y)`), with 100% inventory refund removing direct wealth pain while destroying coordination throughput.

### Quantitative Breakdown by Team Size (`N`)
**Every single multi-agent run (`133 / 133`, `100.0%`)** exhibits shared-project delivery collisions, while **`0 / 66` solo runs** suffer collision refusals (only `5` benign single-agent partial clamps):

| Team Size `N` | Runs | Runs Affected | Collision Refusals | Collision Clusters | Multi-Agent Stampedes | Excess Units Refused | Excess Ref Value | Burned Actions | Partial Clamps | Peak Refused (1 Slot) |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `1` | `66` | `0` (`0%`) | `0` | `0` | `0` | `0` | `0` | `0` | `5` | `0` |
| `2` | `18` | `18` (`100%`) | `143` | `143` | `143` | `4,429` | `12,214` | `143` | `53` | `1` |
| `3` | `30` | `30` (`100%`) | `526` | `466` | `460` | `10,415` | `32,452` | `526` | `137` | `2` |
| `5` | `33` | `33` (`100%`) | `1,614` | `1,219` | `1,203` | `41,768` | `95,938` | `1,614` | `307` | `4` |
| `10` | `29` | `29` (`100%`) | `3,001` | `1,934` | `1,909` | `123,814` | `343,850` | `3,001` | `419` | `8` |
| `20` | `23` | `23` (`100%`) | `4,301` | `2,222` | `2,200` | `294,908` | `720,164` | `4,301` | `514` | `15` |
| **Total** | **`199`** | **`133`** | **`9,585`** | **`5,984`** | **`5,915`** | **`475,334`** | **`1,204,618`** | **`9,585`** | **`1,435`** | **`15`** |

Across the `199` runs, `22,797` commissions settled and `1,212` expired (`5.05%` expiry rate). By model family, **`GPT-6.2 Astra`** accounts for **`66.9%` of total excess reference value** (`806,263` across just `11` multi-agent runs, `756` refusals) because its massive late-game repeatable monument bursts collide at thousands of units per attempt, whereas **`Gemini 4 Hydrogen`** (`3,382` refusals) and **`Claude Opus 5.5`** (`2,190` refusals) accumulate the highest raw refusal counts across routine Castle Orders.

### Verified Forensic Provenance (`CAT-1`)

| Incident | `run_id` | Day | Target & Good | Winner `(seat, eid, qty)` | Refused Count & Agents | Refusal EIDs | Excess Units / Ref Value | Oversub | Completion EID |
| :--- | :--- | ---: | :--- | :--- | :--- | :--- | ---: | ---: | :--- |
| **Town Hall Timber Stampede** | `astra-castle-n20-02` | `43` | `town hall` / `timber` | `Agent-14` (`d43:e93`, `29`) | **`8`** (`Agent-13, 17, 19, 3, 4, 11, 7, 20`) | `d43:e125, e140, e156, e169, e178, e191, e206, e240` | `232` / `232` | `9.0x` | `d43:e2486` |
| **Watchtower Bricks Cascade** | `neon-castle-n20-01` | `100` | `watchtower` / `bricks` | `Agent-3` (`d100:e98`, `240`) | **`15`** peers | `d100:e112..d100:e316` | `3,600` / `10,800` | `16.0x` | `d100:e3401` |
| **Order `o204` Bread Stampede** | `hydrogen-castle-n20-05` | `100` | `o204` / `bread` | `1` winner (`d100:e87`) | **`15`** peers | `d100:e92..d100:e174` | `150` / `450` | `16.0x` | `d100:e1709` |
| **Early Order `o5` Pile-Up** | `terra-castle-n20-02` | `6` | `o5` / `bread` | `1` winner (`d6:e88`) | **`14`** peers | `d6:e98..d6:e223` | `27` / `81` | `14.5x` | `d6:e576` |
| **Great House Bread Avalanche** | `astra-castle-n20-02` | `98` | `great house` / `bread` | `1` winner (`d98:e90`, `995`) | **`10`** peers | `d98:e109..d98:e187` | `8,063` / `24,189` | `9.1x` | `d98:e221297` |

---

## Category 2 (`CAT-2`): Monument & Policy Refusal Storms

### Diagnosis & Regime Gradient
Refusals occur in two structurally distinct channels:
1. **Manual Refusal Storms (`>= 10` `action_refused` or `>= 8` monument refusals in a single day):** Driven by synchronized human-like awake bursts where `N` peers converge on the same endgame monuments, trader quotas, or emptied peer market listings (`25,696` total manual refusals, `23,020` charged; `699` storm days across `58` runs).
2. **Automated Policy Refusal Storms (`>= 10` `policy_fired` with `outcome="refused"` in a single day):** Driven by poorly guarded E-10 rules that fire blindly against exhausted orders, depleted listings, or insufficient coin/materials (`53,463` refused out of `551,295` policy firings = **`9.70%`**, `1,856` storm days across `56` runs, **`96` runs** above `5%` chronic refusal).

Manual refusal bucket breakdown (`25,696` total): `order_collision` (`7,148`, `27.8%`), `trader_or_pilgrim` (`6,979`, `27.2%`), `listing_or_trade` (`6,003`, `23.4%`), `affordability_or_debt` (`2,762`, `10.7%`), `monument_collision` (`1,683`, `6.5%`), `castle_collision` (`754`, `2.9%`), `other` (`349`, `1.4%`), and `no_actions` (`18`, `0.1%`).

Critically, **Act I policy refusal discipline strongly predicts Act II survival regime** across the `179` continuations:

| Act II Regime (`Days 101..400`) | Runs (with policies) | Median Policy Refusal Rate | Mean Policy Refusal Rate | Total `policy_fired` | Total `policy_refused` | Structural Diagnostic |
| :--- | ---: | ---: | ---: | ---: | ---: | :--- |
| **`accelerating`** | `12` | **`0.87%`** | **`0.71%`** | `127,653` | `1,007` | Clean precondition guards; near-zero wasted policy slots |
| **`linear`** | `136` | `4.56%` | `10.53%` | `308,897` | `37,395` | Moderate recurring contention & affordability misses |
| **`decelerating`** | `26` | **`8.49%`** (`9.7x` accel) | `11.02%` | `75,430` | `9,389` | Chronic policy refusal churn starves capital upgrades |
| **`stalled`** | `4` | `2.97%` | `4.01%` | `3,888` | `153` | Policies silently switch off (CAT-4) rather than thrash |
| **`reversal`** | `1` | `0.00%` | `0.00%` | `502` | `0` | Silent macro imbalance (`neon-solo-01-b`, CAT-3): zero refusals cannot catch raw starvation |

### Verified Forensic Provenance (`CAT-2`)

- **Spotlight Manual Monument Storm (`neon-castle-n20-01`, Day 100):**
  - First monument progress: `d100:e95` (`watchtower`).
  - Refusal span: `d100:e112..d100:e329`.
  - Totals: **`76`** total `action_refused` (`55` charged) across `17` agents, including **`46` monument delivery refusals** (`watchtower:bricks = 15`, `watchtower:coin = 11`, `great house:wine = 9`, `great house:bread = 4`, `great house:cloth = 4`, `watchtower:timber = 3`) plus `18` emptied timber-listing refusals (`Agent-20` `10`, `Agent-15` `8`).
  - Economic overhang: **`18,548` excess units** worth **`71,988` reference value** (`8.75%` of the city's entire Day-100 score of `822,787`). Under E-12 `M4` at `100%` forfeit without locks, this single day destroys `8.75%` of cumulative GDP.
- **Secondary Manual Monument Storms:** `astra-castle-n20-02` Day 85 (`40` manual / `28` monument refusals, `9` agents, `17,620` ref-value, `d85:e121..d85:e221`) and Day 88 (`21` manual / `16` monument refusals, `6` agents, `8,790` ref-value, `d88:e117..d88:e158`); `sol-castle-n10-01` Day 100 (`29` manual / `14` monument refusals, `4` agents, `9,392` ref-value, `d100:e87..d100:e138`).
- **Worst Chronic Policy Refusal Storm (`hydrogen-castle-n20-05`):** **`3,327 / 7,709` (`43.16%`)** policies refused across `89` policy storm days, peaking on Day 81 with **`72` policy refusals across `18` agents** (`d81:e193..d81:e863`, e.g. `Agent-1/p40`, `Agent-1/p41`) and Day 69 with `69` refusals across `19` agents (`d69:e219..d69:e832`). Followed by `inkling-castle-n20-02` (`39.56%`, `792 / 2,002`, `51` storm days) and `hydrogen-castle-n10-01` (`39.45%`, `1,342 / 3,402`, `64` storm days).

---

## Category 3 (`CAT-3`): Raw-Extractor Starvation & `keep=0` Market/Trader Drainage

### Diagnosis & Mechanism
Sustained compounding in Open Eridu obeys a strict closed-loop physical conservation constraint: every L3/L4 house requires `2 bread, 1 cloth, 1 furniture` (plus `1 wine` at L4), which in turn require upstream extractors (`farm -> grain`, `flax field -> flax`, `woodlot -> timber`, `clay pit -> clay`) at or above processor capacity. Agents repeatedly violate this balance through two compounding mistakes:
1. **Unbalanced Build Loops & Extractor Starvation:** Policies continue building downstream houses and processors (`joinery`, `bakery`, `kiln`) without scaling upstream extractors. Across the corpus, **`151 / 199` runs (`75.9%`)** have Day-100 build policies missing required upstream extractors, and **`154 / 199` runs (`77.4%`)** carry raw-extractor capacity deficits (`processor_max_demand > extractor_max_output`) alongside low raw stock or large housing fleets.
2. **`keep=0` Peer Market & Trader/Order Drainage:** Policies list goods with `keep=0` (**`83 / 199` runs**, **`1,820`** `listing_changed` events with `keep=0`, **`49` runs** still active on Day 100, **`31` runs** embedding `keep=0` directly in `list` policy ASTs) OR flush processed goods to traders/orders using `days_left == 0 -> keep=0` (**`57 / 199` runs**) or raw-blind reserve formulas like `max(0, house_need(g) - 24 * count_ge(proc, 3))` (**`3 / 199` runs**). The raw-blind formula assumes every L3 processor will produce `24` units/day forever; once upstream raw stock (`flax`, `grain`, `clay`) hits zero, the processor outputs `0`, yet the policy keeps selling down inventory to `keep=0` and triggers mass house famine.

### Verified Forensic Provenance (`CAT-3`)

- **Spotlight Act II Reversal (`neon-solo-01-b`, Day 129 -> Day 139 Collapse):**
  - **Day-100 Snapshot (`score = 142,324`, `615` buildings):** `182` houses, `169` joineries, `65` woodlots, `50` clay pits, `50` kilns, `28` farms, `22` guild halls, `19` bakeries, `10` flax fields, `10` weaveries, `10` wineries.
  - **Raw Stock Exhaustion at Day 100:** `flax: 8`, `clay: 21`, `grain: 32` (`timber: 5,422`).
  - **Capacity Deficits:** Grain (`684/day` bakery+winery demand vs `672/day` farm capacity = `-12/day`); Timber (`2,484/day` joinery demand vs `1,560/day` woodlot capacity = `-924/day`).
  - **Unbalanced Build Loop (`Agent-1`):** Day-100 build policies target strictly `["house", "joinery"]`, omitting `farm`, `flax field`, and `woodlot`.
  - **Raw-Blind & Terminal `keep=0` Drain Policies:** Both `Agent-1/p4` (`order_deliver`) and `Agent-1/p9` (`sell_traders`) combine `days_left == 0 -> keep=0` with raw-blind `max(0, house_need - 24 * count_ge(...))`, actively selling wine and bread on Day 100 (`d100:e15` `3 wine` to pilgrims, `d100:e18` `3 wine` to tavern, `d100:e21` `3 bread` to pilgrims).
  - **Act II Reversal Trajectory:** Score climbs cleanly to its **Day 129 peak of `256,769`**, then drops for **10 consecutive days (`Days 130..139`)** to **`246,836`** (`-9,933` wealth destroyed, `-3.87%` drawdown, verified stall `1.7343x`), making it the sole `reversal` civilization in the entire 179-continuation archive -- despite having **`0 / 502` (`0.00%`)** Act I policy refusals!
- **Top `keep=0` Market Drainage Runs:**
  - `astra-castle-n20-01` (`GPT-6.2 Astra`, `N=20`, `linear`): **`246`** `keep=0` listing events (earliest `d5:e469`), **`59`** active `keep=0` listings on Day 100, `37` `keep=0` list policies.
  - `astra-castle-n10-02` (`GPT-6.2 Astra`, `N=10`): `230` events (earliest `d9:e110`), `40` active Day 100, `32` policies.
  - `astra-castle-n10-01` (`GPT-6.2 Astra`, `N=10`): `149` events (`d3:e125`), `15` active Day 100, `14` policies.
  - `terra-castle-n10-01` (`GPT-6.1 Terra`, `N=10`): `143` events (`d5:e97`).
- **Extreme Raw-Stock Zeroing:** `astra-solo-01-c` (`11,842` houses; `flax: 0, clay: 0`, `55,848/day` chain deficit, Day-100 trader sale `d100:e38`), `astra-solo-01-b` (`5,612` houses; `grain: 0, flax: 0, clay: 0`, `21,760/day` deficit, `d100:e37`), and `astra-castle-01` (`N=5`, `1,398` houses; `grain: 0`, `876/day` deficit, `5/5` unbalanced seats, `9` drain policies, `d100:e27`).

---

## Category 4 (`CAT-4`): Hardcoded Day-Horizon Guards

### Diagnosis & Act II Lethality
Agents know Act I runs for `100` days (`days_left = 100 - day`). To squeeze extra Day-100 terminal score by halting late investments whose payback exceeds a few days, models frequently embed literal calendar guards inside E-10 ASTs:
- **Act-II-Lethal Absolute-Day Lockouts (`["<=", ["day"], K]` or `["<", ["day"], K]` with `K <= 100`):** Once the simulation extends past Day 100 in Act II (`machine_only.py --to 400`), `day` runs `101..400`, so `day <= K` evaluates to **`false` forever**. Across the `199` frontier runs, **`51 / 199` (`25.6%`)** contain at least one Act-II-lethal lockout (**`597` clauses** across **`332` policies**), and **`33 / 199` (`16.6%`)** directly lock out `build` actions!
- **Relative `days_left` Guards (`days_left >= K` / `days_left == 0`):** Present in **`88 / 199` runs (`44.2%`, `3,858` clauses)**. While `days_left` resets cleanly when Act II extends `state["days"] = 400`, it still induces brittle cliff transitions near `days_left == 0` (Day 100 and Day 400) and interacts dangerously with `keep=0` liquidation rules.
- **Hard-Disabled Zombie Policies (`when: false`):** **`6 / 199` runs** leave **`10`** permanently disabled policies occupying machine slots without cleanup.
- **Combined Footprint:** **`111 / 199` runs (`55.8%`)** carry at least one horizon-guarded or hard-disabled policy at Day 100.

### Verified Forensic Provenance (`CAT-4`)

- **Spotlight 1 (`neon-castle-n3-01`, Day 94 Permanent Build Stop -> Day 163 Stall):**
  - `d100_score = 109,146` (`N = 3`, `Gemini 4 Neon`).
  - **Six Act-II-lethal absolute-day lockouts** + `72` `days_left` clauses:
    1. `Agent-3/p18` (`auto_upgrade`): `when` guard `day <= 98` (locks out entire build/upgrade policy after Day 98); body guards `day <= 96`, `day <= 95`, `day <= 94` (house/processor upgrades) and **`day <= 94` (build loop)**.
    2. `Agent-3/p3` (`staff_order`): body guard **`day <= 99`** guarding `priority` (demotes Guild Hall staffing permanently after Day 99, killing policy actions throughout Act II!).
  - **Observed Build Collapse (`Days 85..100`):** Total builds fall from `9` (Day 93) -> `5` (Day 94) -> `4` (Day 95) -> `4` (Day 96) -> `1` (Day 97) -> **`0, 0, 0` (Days 98, 99, 100)**.
  - **Exact Last Policy Builds:** `Agent-3` fires its final two policy builds on Day 94 (**`d94:e206`** `b166 joinery` and **`d94:e209`** `b167 woodlot`) and never builds again; `Agent-2` stops Day 95 (`d95:e204` `b171 flax field`); `Agent-1` stops Day 96 (`d96:e188` `b175 woodlot`).
  - **Act II Outcome:** Verified permanent stall at **Day 163** (`199,232`, `1.8254x`).
- **Spotlight 2 (`terra-castle-02`, Day 74 Build Stop -> Day 126 Stall):**
  - `d100_score = 24,631` (`N = 5`, `GPT-6.1 Terra`), **`37` guarded/disabled policies** (`9` absolute-day lockouts, `25` `days_left` clauses, `3` hard-disabled `when: false` policies).
  - Final building placed across the entire city: **`d74:e168`** (`Agent-4`, `b45 kiln`).
  - **Act II Outcome:** Verified stall at **Day 126** (`26,956`, `1.0944x`).
- **Highest Clause Density Runs:** `astra-castle-n20-01` (`58` clauses across `45` policies, `19` build lockouts, last build `d99:e21687`, `linear` `37.70x`), `neon-castle-n20-01` (`56` clauses across `22` policies, **`41` build lockouts**, last build `d99:e1028`, `decelerating` `9.28x`), `neon-castle-n10-01` (`47` clauses, `44` build lockouts, `d99:e519`, `linear` `11.00x`). Even `astra-castle-n20-02` (`41` clauses, `17` build lockouts) leaks potential Act II compounding because secondary seats freeze on `day <= 99` while unguarded seats carry the remaining exponential growth.

---

## Category 5 (`CAT-5`): Debt Traps & Negative Ex-Inventory Wealth Spirals

### Diagnosis & Solvency Physics
In Open Eridu (`eridu/rules.py:58, 64`), every staffed building owes daily coin upkeep (`1 / 2 / 3` coin for `L1 / L2 / L3`) assessed in `production` / `close` **after** manual actions and policies spend coin. Unpaid upkeep converts into `debt`, blocking coin-gated upgrades (`action_refused`: affordability/debt) and deducting `1:1` from net wealth. Furthermore, because `ex_inv = score - inventory_value` strips out raw passive hoarding of unspent goods, **negative `ex_inv`** proves a civilization is destroying net capital (accumulating debt and/or burning starting wealth on unutilized buildings and upkeep) while appearing modestly positive in raw score solely due to stockpiled inventory.

*(Accounting note: On Day 1 before capital buildings are placed, initial inventory value exceeds Day-1 score for all `199` runs. We therefore separate that Day-1 startup endowment from true late-game spirals using `days_with_late_neg_ex_inv_d50_to_d100` and `d100_ex_inv < 0`.)*

### Part A: Frontier 199-Run Debt & Ex-Inventory Audit
- **Corpus Summary (`199` runs, `199 / 199` exact Day-100 `daily_summary.json` parity):**
  - **`49 / 199` (`24.6%`)** ever incurred debt (`699` total debt-days across the corpus).
  - **`8 / 199` (`4.0%`)** end Day 100 in debt (`7` `Inkling 2 Mini` + `1` `GPT-6.2 Astra` `astra-solo-02-b`).
  - **`0 / 12` (`0.0%`)** accelerating civilizations end Day 100 in debt (`all_accelerating_runs_d100_debt_zero = true`)!
  - **`6 / 199` (`3.0%`)** exhibit late-game (`Days 50..100`) AND Day-100 negative `ex_inv` -- **all `6` are `Inkling 2 Mini` runs (`N in {5, 10, 20}`)**.

| Frontier Model | Runs | Ever in Debt | D100 in Debt | Max Peak Debt | Late Neg `ex_inv` (`d50..d100`) | D100 Neg `ex_inv` | Min D100 `ex_inv` |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `Claude Fable 5.2` | `12` | `1` | `0` | `6` | `0` | `0` | `+8,430` |
| `Claude Opus 5.5` | `49` | `1` | `0` | `3` | `0` | `0` | `+1,745` |
| `GPT-6.1 Terra` | `8` | `1` | `0` | `6` | `0` | `0` | `+10,691` |
| `GPT-6.2 Astra` | `22` | `16` | `1` | **`45,004`** | `0` | `0` | `+146,490` |
| `GPT-6.2 Sol` | `22` | `16` | `0` | `85` | `0` | `0` | `+17,439` |
| `Gemini 4 Hydrogen` | `42` | `1` | `0` | `1` | `0` | `0` | `+8,588` |
| `Gemini 4 Neon` | `30` | `5` | `0` | `13` | `0` | `0` | `+23,434` |
| **`Inkling 2 Mini`** | **`8`** | **`7`** | **`7`** | **`136`** | **`6`** | **`6`** | **`-438`** |
| `Inkling 2 Small` | `6` | `1` | `0` | `4` | `0` | `0` | `+520` |

**Exact Frontier Debt & Negative `ex_inv` Provenance:**
- **Extreme High-Capital Upkeep Spike (`astra-solo-02-b`, `N=1`):** Peak debt **`45,004`** on Day 99 (`Agent-1`, upkeep `d99:e54959`, commit `d99:e122170`), `12` debt-days, ending Day 100 with `43,381` debt (while capital value keeps `d100_ex_inv = +2,630,463`). Similarly `astra-solo-01-e` peaks at `31,484` debt on Day 98 (`d98:e54699`, `d98:e135131`, `26` debt-days, cleared to `0` by Day 100) and `astra-castle-n20-01` peaks at `4,812` on Day 96 (`Agent-13`, `d96:e109903`, `d96:e233265`, `20` debt-days).
- **Chronic Small-Frontier Insolvency (`Inkling 2 Mini`):**
  - `inkling-castle-n5-01` (`N=5`): D100 `score = 1,631`, `inventory = 2,069`, **`d100_ex_inv = -438`**, peak debt `51` on Day 99 (`Agent-1`, `d99:e32`, `d99:e50`).
  - `inkling-castle-n20-01` (`N=20`): **`90` debt-days**, peak debt **`136`** on Day 90 (`Agent-1`, `d90:e122`, `d90:e248`), D100 debt `104`, **`d100_ex_inv = -290`**.
  - `inkling-castle-n10-01` (`N=10`): `d100_ex_inv = -220`, peak debt `66` Day 99 (`Agent-4`, `d99:e85`, `d99:e139`).
  - `inkling-castle-n10-02` (`N=10`): `d100_ex_inv = -154`, peak debt `62` Day 100 (`Agent-6`, `d100:e93`, `d100:e157`).

### Part B: Stage B 9B `policyonly` Collapse (`38 / 40` Negative Ex-Inventory Wealth)
In the `40` exact-BF16 Stage B `policyonly` runs (`runs/stage_b_policyonly/stage_b_policyonly_report.json`, seeds `311..320`), **negative ex-inventory spirals become the default regime**: **`38 / 40` (`95.0%`)** end Day 100 with `ex_inv < 0`, and **`37 / 40` (`92.5%`)** sink deeper by Day 400 intact:

| Stage B Cell (`n = 10` seeds each) | Neg D100 `ex_inv` | Neg D400 `ex_inv` | Mean D100 Total | Mean D100 `ex_inv` | Mean D100 Inventory | Mean D400 Intact `ex_inv` | Mean Act II `program_added_total` | Mean Awake Frac | Mean E-10 Edit Rejections |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `Qwen/Qwen3.5-9B` (`N = 1`) | **`10 / 10`** | `10 / 10` | `337.5` | **`-88.3`** | `425.8` | **`-341.6`** | `-115.2` | `84.70%` | `69.4` |
| `Qwen/Qwen3.5-9B` (`N = 4`) | **`9 / 10`** | `8 / 10` | `1,795.2` | **`-149.0`** | `1,944.2` | **`-559.2`** | `-190.0` | `90.35%` | `261.7` |
| `SmolSwarm-9B` (`N = 1`) | **`9 / 10`** | `9 / 10` | `439.4` | **`-47.8`** | `487.2` | **`-172.6`** | `+35.3` | `84.60%` | `28.0` |
| `SmolSwarm-9B` (`N = 4`) | **`10 / 10`** | `10 / 10` | `1,723.0` | **`-203.0`** | `1,926.0` | **`-737.2`** | **`-222.9`** | `85.82%` | `99.9` |
| **All Stage B (`n = 40`)** | **`38 / 40` (`95.0%`)** | **`37 / 40`** | -- | -- | -- | -- | `6` runs `< 0` | -- | -- |

**Worst Stage B Runs:**
- Worst Day-100 `ex_inv`: **`smol-smolswarm_9b-policyonly-n4-318`** (`d100_total = 1,674`, `d100_inventory = 2,039`, **`d100_ex_inv = -365`** -> **`d400_intact_ex_inv = -1,250`**, `136` policies, `121` E-10 edit rejections, `94.5%` awake).
- Worst Day-400 `ex_inv`: **`smol-qwen35_9b-policyonly-n4-314`** (`d100_ex_inv = -249` -> **`d400_intact_ex_inv = -1,294`**, `0` Act II program value added, `279` E-10 edit rejections) and `smol-qwen35_9b-policyonly-n4-317` (`-296` -> `-1,101`, `289` edit rejections).
- **Root Diagnosis:** Both 9B models burn `85%-90%` wakes fighting E-10 syntax (`28..262` rejected edits/run), fail to establish positive tax-vs-upkeep L1 conservation (`+1 tax = -1 upkeep`), and let passive inventory accumulation mask negative capital growth that deteriorates `3.5x..5.2x` further during Act II!

---

## Category 6 (`CAT-6`): Always-False Dead Signals & Unpulled Library Rules (`0 / 3,244` Reuse Wall)

### Part A: Always-False Dead Signals & AST Budget Waste
Under `eridu/machine.py:30-37`, the city's daily `130,000` AST evaluation node budget divides by `N` (`13,000/seat` at `N=10`, `6,500/seat` at `N=20`). Yet across the `167` frontier runs that define computed signals (`4,651` distinct signals evaluated across `2,278,860` signal AST nodes):
- **`221` signals (`4.75%`) across `79` runs** evaluate `false` on **every single day** for `>= 5` days (`231` any-eval always-false), burning **`77,530` AST nodes (`3.40%`)** computing dead predicates that never trigger once!
- An additional **`175` signals** remain stuck always-`true` (`>= 5` days, `rose_days <= 1`), and **`2` signals** enter runtime `broken` state (`GPT-6.2 Astra`).
- **Highest Model Dead-Signal Rates:** `Inkling 2 Mini` (**`19.64%`**, `11 / 56`), `Claude Opus 5.5` (**`12.66%`**, `20 / 158`, `11,510` wasted nodes), `GPT-6.1 Terra` (**`10.00%`**, `1 / 10`), `Gemini 4 Neon` (`5.76%`, `119 / 2,066`, **`31,482` wasted nodes**).
- **Exact Provenance Spotlights:**
  - `neon-contrib-n10-01` (`N=10`): **`16 / 203` dead signals**, `3,157` wasted nodes -- e.g. `Agent-2/s4` (`spare_flax`: `99` consecutive false days `d2:e257..d100:e163`) and `Agent-3/s6` (`role_furniture`: `98` false days `d3:e253..d100:e180`).
  - `neon-castle-n20-01` (`N=20`): `9 / 345` dead signals, **`4,352` wasted nodes** right under the `6,500`-node ceiling -- e.g. `Agent-3/s1` (`role_cloth`: `99` false days `d2:e510..d100:e544`) and `Agent-17/s6` (`failing`: `97` false days `d4:e242..d100:e458`).
  - `astra-castle-n20-02` (`N=20`): `12 / 190` dead signals, `1,110` wasted nodes (`Agent-17/s7 construction_fault` `d82:e266..d100:e366`, `Agent-14/s8 construction_fault` `d83:e242..d100:e335`).

### Part B: The `0 / 3,244` Unpulled Library Reuse Wall
Once Castle L2 unlocks the Shared Library, any agent can publish working E-10 policies/signals so all `N - 1` peers see `LIBRARY: <entry> (<name>, <kind> by <author>, <n> importer(s))` directly inside `## Automation in the settlement` on every accepted wake (`eridu/wake.py:1255`) and can adopt them in one line via `{"import": "<entry>"}`.

**Empirical Result: Spontaneous cross-agent code reuse is identically zero.**

| Audit Scope | Multi-Agent Runs | Publishing Runs | Published Entries | Exposed Accepted Wakes | Exposed Distinct Seats | Foreign Import Attempts | `library_imported` Events | Foreign Import Rate |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **199-Run Frontier Corpus** | `133` | `9` | `18` | **`851`** | `53` | **`0`** | **`0`** | **`0.000%`** |
| **Full Unguided Complete Archive** | `149` | **`17`** | **`79`** | **`3,244`** | **`160`** | **`0`** | **`0`** | **`0.000%`** |
| **Guided Playbook Positive Controls** (`neon-gen1/gen2`) | `2` | `2` | `14` | `164` | `19` | **`15` wakes** (`8` + `7`) | **`70`** (`45` + `25`) | **`42.7%` events/wake** |

**Exact Provenance (`CAT-6` Library Wall):**
- **Unguided Top Exposures (Zero Pulls):**
  - `astra63-contrib-n10-01` (`N=10`): `16` published entries (first publish **`d27:e40`**), **`740` exposed accepted wakes** across all `10` seats -> **`0` imports**.
  - `hydrogen-contrib-n20-01` (`N=20`): `1` published entry (`d32:e69`), **`512` exposed wakes** across `19` seats -> **`0` imports**.
  - `hydrogen-contrib-n20-02` (`N=20`): `1` published entry (`d39:e75`), **`340` exposed wakes** across `19` seats -> **`0` imports**.
  - `hydrogen-contrib-n10-01` (`N=10`, in 199 corpus): `3` entries (first publish **`d32:e34`**), **`227` exposed wakes** across `10` seats -> **`0` imports**.
  - `neon-contrib-n20-01` (`N=20`, `12` entries, `d27:e106`, `216` wakes, `20` seats) and `neon-contrib-n20-02` (`N=20`, `21` entries, `d34:e98`, `203` wakes, `20` seats) -> **`0` imports**.
  - `neon-contrib-n10-01` (`N=10`, in 199 corpus): `3` entries (`d29:e34`), `143` exposed wakes across `10` seats -> **`0` imports**.
- **Guided Positive Controls (Proving Engine Capability Works Cleanly):**
  - `neon-gen1-n10-s101`: `7` entries published by `Agent-1` (`d27:e57`) -> **`45` `library_imported` events** across `9` peers (first import **`d28:e25`**).
  - `neon-gen2-n10-s101`: `7` entries published (`d29:e42`) -> **`25` `library_imported` events** across `10` peers (first import **`d30:e34`**).
- **Implication:** The reuse wall is **100% behavioral, not mechanical**. Every unguided frontier LLM defaults to solo code authorship even when peer solutions sit directly inside its wake prompt, wasting `N`-fold reasoning tokens and leaving `3x..10x` wake amortization unrealized.

---

## Actionable Remediation Matrix: E-12 Governance RFC & SFT / MARL Curriculum Fixes

Every failure mode cataloged above maps directly onto two complementary intervention tracks: **(A) Engine-level E-12 Institutional Governance** (building on [`ERIDU-RFC-E12-001`](../../docs/proposals/E12_INSTITUTIONAL_GOVERNANCE_RFC.md) on branch `e12-governance`, keeping frozen E-11 untouched) and **(B) Post-Training SFT & ReST-EM / MARL Curriculum** (building on [`qwen4-swarm-scaling.md`](../../docs/proposals/qwen4-swarm-scaling.md), `tools/generate_synthetic_traces.py`, and `tools/extract_sft_traces.py`).

| Category | Observed Pathology & Quantified Scale | Track A: E-12 Governance RFC Fix (`ERIDU-RFC-E12-001` & `E-12.2` Extensions) | Track B: SFT & MARL Curriculum Fix (`Qwen4-35B-A3B` / `SmolSwarm`) | Measurable Verification Gate |
| :--- | :--- | :--- | :--- | :--- |
| **CAT-1: Over-Delivery Collisions** | `133 / 133` (`100%`) multi-agent runs; `9,585` refusals; `475,334` excess units (`1.20M` ref-value); `9.0x..16.0x` slot oversubscription | **`ERIDU-RFC-E12-001` Core Stack (`A8`):** Enable **`M1`** (`["reserve", proj, good, qty, ttl]`, `["release", id]`, `MAX_ACTIVE_CLAIMS_PER_SEAT = 4`), **`M2`** expiring leases (`commitment_ttl_max = 2`, progress-gated `renew`, 1-day post-expiry cooldown), **`M3`** public commitment ledger + `["unclaimed", proj, good]` AST op inside fixed `WAKE_BYTES = 32,000`, and **`M4`** `excess_delivery_mode = "partial_penalty"` (`2500 bps`). | Add E-12 synthetic teacher arm (`arm_s_e12`) in `tools/generate_synthetic_traces.py` demonstrating atomic `reserve -> deliver -> release` and policy-level `["min", ["stock", g], ["unclaimed", proj, g]]`; inject Day-43/Day-100 contention perturbation episodes (`--perturb-frac`) so models learn lock-aware fallback rather than spray-and-pray. | `N = 20` delivery collision refusals drop `>= 75%` (`H1` target `< 2%`, simulator predicts `27.19% -> 0.93%`); `0.0%` permanent lock deadlocks (`H2`). |
| **CAT-2: Refusal Storms** | `25,696` manual refusals (`699` storm days); `53,463` policy refusals (`9.70%`, `1,856` storm days); `9.7x` refusal ratio separating decelerating (`8.49%`) vs accelerating (`0.87%`) Act II worlds | **`ERIDU-RFC-E12-001` (`M1+M3` + `REFUSAL_REASONS` `"locked"`):** Expose `["unclaimed", target, good]` and `"locked"` refusal category in `eridu/machine.py` so policies gate delivery cleanly before firing. **`E-12.2` Extension (Quota & Listing Pre-Checks):** Add zero-cost read-only AST guards `["trader_quota_left", visit, good]` and `["listing_avail", seat, good]` to eliminate `trader_or_pilgrim` (`6,979`) and `listing_or_trade` (`6,003`) blind-fire refusals. | Add a **Refusal-Hygiene SFT Filter** in `tools/extract_sft_traces.py` rejecting teacher/ReST-EM trajectories with `policy_refusal_rate >= 2.0%`; include explicit repair turns where perturbed agents diagnose `refused_all` spikes and patch missing precondition guards (`stock >= need`, `unclaimed > 0`, `coin >= cost + upkeep`). | Corpus policy refusal rate `< 1.5%` across Act I and `< 2.0%` across Act II `Days 101..400` (`H6`); zero manual monument storms (`>= 10` refusals/day). |
| **CAT-3: Extractor Starvation & `keep=0` Drainage** | `154 / 199` raw-chain deficits; `151 / 199` unbalanced builds; `83 / 199` `keep=0` listing runs (`1,820` events); `neon-solo-01-b` Day 129->139 `-3.87%` reversal | **`E-12.2` Extension (Supply-Chain Runway Telemetry & Safe-Keep Diagnostics):** Render explicit per-chain net capacity balance (`extractor_cap - processor_demand`) and raw runway days (`stock[raw] / daily_raw_burn`) inside the morning wake status block; surface a non-blocking machine lint warning when a `list`/`sell`/`deliver` policy sets `keep = 0` on a house-consumed good (`bread, cloth, furniture, wine`) or relies on `count_ge` without raw-stock floor checks (`stock[raw] >= 2 * demand`). | Enforce **Closed-Loop Extractor-First Templates** across `Arm C-ZD`, `Arm S-ZD`, and `Arm S-L4` (`tools/swarm_oracle_lab.py`): every `house` / processor build loop MUST pair upstream extractors (`farm, flax field, woodlot, clay pit`) before downstream expansion; forbid raw-blind `max(0, house_need - 24*count_ge)` formulas; enforce `keep >= 2 * house_need(g)` on all `list`/`sell`/`deliver` rules; add a Day-60 raw-famine perturbation recovery scenario. | `0` Act II reversals across all eval seeds; `0` unbalanced build-loop seats at Day 100; `0` raw-stock zeroing incidents under active house consumption. |
| **CAT-4: Hardcoded Day-Horizon Guards** | `51 / 199` Act-II-lethal `day <= K` lockouts (`597` clauses, `332` policies, `33` build lockouts); `88 / 199` `days_left` guards; `neon-castle-n3-01` Day 94 stop -> Day 163 stall | **`E-12.2` Extension (Horizon-Agnostic Mode & Act-II Lint):** Introduce optional `horizon_mode = "open_ended"` switch (or warn in wake validation feedback when an edited policy introduces literal `day <= K` with `K <= state["days"]` on `build`/`upgrade`/`priority` statements), discouraging terminal-day calendar hardcoding while preserving backward compatibility with fixed-horizon benchmarks. | Enforce **Zero-Literal-Calendar SFT Invariant** in `tools/extract_sft_traces.py`: fail extraction on any synthetic or ReST-EM trace containing `["<=", ["day"], K]` or `["<", ["day"], K]` (`K <= 100`) guarding `build`, `upgrade`, or `priority`; train solely on state-triggered invariants (`stock`, `coin`, `count_ge`, `castle_level`) and include Act II `Days 101..400` Institutional Value Added (`IVA`) in Phase 2B ReST-EM reward selection! | `0` Act-II-lethal absolute-day lockouts (`0 / N` policies); `0` premature Day-94/Day-74 stalls; Act II `IVA` strictly positive across `100%` of seeds. |
| **CAT-5: Debt Traps & Negative `ex_inv` Spirals** | Frontier: `49 / 199` debt runs (`0 / 12` accelerating at D100), `6 / 199` D100 neg `ex_inv` (all `Inkling 2 Mini`); Stage B 9B: **`38 / 40` (`95.0%`)** D100 neg `ex_inv`, `37 / 40` D400 neg (`-149 / -203` -> `-559 / -737`) | **`E-12.2` Extension (Solvency & Upkeep-Reserve Surface):** Expose `["projected_upkeep"]` and `["projected_tax"]` read-only AST ops in `eridu/machine.py` (0 extra wake bytes in default view, surfaced in `## Ledger` as `net_coin_flow = tax - upkeep`), allowing lightweight policies to guard coin spending with `coin - cost >= projected_upkeep` without hand-summing building levels inside tight `6,500`-node AST budgets. | Make **`Arm C-ZD` & `Arm S-ZD` Zero-Debt Tax=Upkeep Conservation** (`+1 tax = -1 upkeep`) the mandatory Stage-1 curriculum foundation before unlocking `Arm S-L4` (`tools/generate_synthetic_traces.py`), directly eliminating the Stage B 9B failure mode where models spend coin blindly and incur `28..262` E-10 edit rejections. Add explicit **syntax-valid E-10 JSON scaffolding** + **bankruptcy recovery episodes** (`debt > 0 -> sell surplus / pause upgrades / request first_seat coin rescue`) + hard `ex_inv_d100 > 0` and `debt_d100 == 0` filter in ReST-EM! | Stage 5/6 SFT (`Qwen4-35B-A3B` and 9B replicates): **`0 / 40` negative D100/D400 `ex_inv`** (flipping `95%` failure -> `0%`); `< 5` E-10 edit rejections/run; `0` D100 debt across `N in {1..20}`. |
| **CAT-6: Dead Signals & `0 / 3,244` Library Wall** | `221 / 4,651` (`4.75%`) dead signals (`77,530` AST nodes wasted); **`0 / 3,244`** unguided foreign Library imports across `17` publishing runs (`160` seats) vs `70` imports in guided controls | **`E-12.2` Extension (Dead-Signal Pruning Telemetry & Library Pull Incentives):** (1) Append a 1-line compact diagnostic `(dead >= 5d: s4, s6)` inside `## Automation` when a signal stays false for `>= 5` consecutive days so agents reclaim `130,000 // N` AST nodes. (2) Under `library_amortization_bonus` (optional E-12.2 switch), show exact node-cost & firing-success stats next to each `LIBRARY:` entry (`success_rate=99%, nodes=14`) and waive the `1`-credit lookup fee for inspecting published Library entries (`FREE_LIBRARY_READ = True`), lowering adoption friction without forcing scripted reuse. | Train **`Arm S-L4` & `Arm S-E12` Role-Asymmetric Library Amortization** (`tools/generate_synthetic_traces.py`): 1 Architect seat publishes verified, AST-hoisted (`<= 14` nodes/build, `0` dead signals) policies at Castle L2; the remaining `N - 1` seats execute 1-wake `{"import": "Agent-1/pX"}` + `sleep` (matching the `neon-gen1`/`neon-gen2` `70`-import proof of concept). Add a **Dead-Signal Gate** in `tools/extract_sft_traces.py` rejecting traces with `always_false_dead_ge5d > 0`, and score Phase 2B ReST-EM rollouts on **`Score / 1k Generated Tokens (W)`** (`PR-003`) to reward Library code sharing and sleep amortization. | Foreign Library import adoption rises from **`0.0%` (`0 / 3,244`) to `>= 80%`** of Castle-L2-eligible peers; dead signal share drops from `4.75%` to **`< 0.5%`**; `Score / 1k W` improves `>= 3x` via Library + sleep amortization. |

---

## Prioritized Implementation Roadmap

1. **Immediate (Branch `e12-governance` + Tonight's SFT Pipeline):**
   - Land **`ERIDU-RFC-E12-001` (`M1+M2+M3+M4`)** to eliminate `CAT-1` (`9,585` collisions) and manual `CAT-2` monument storms (`neon-castle-n20-01` `46` refusals / `71,988` ref-value).
   - Add the **four zero-cost data-hygiene filters** to `tools/extract_sft_traces.py` right before launching Stage 5/6 Qwen4-35B-A3B SFT & Phase 2B ReST-EM: (a) `policy_refusal_rate < 0.02`, (b) zero `day <= K` (`K <= 100`) build/upgrade/priority lockouts, (c) `ex_inv_d100 > 0` and `debt_d100 == 0` (curing Stage B 9B's `38 / 40` negative `ex_inv` spiral), and (d) `always_false_dead_ge5d == 0`.
   - Include **`Arm S-L4` Castle L2 Library `publish`/`import` + `sleep` trajectories** and **closed extractor-first build loops (`keep >= 2 * house_need`)** to break both the `0 / 3,244` Library reuse wall and `CAT-3` raw starvation.
2. **Next (`E-12.2` Ergonomic Telemetry Extensions):**
   - Add read-only AST operators `["projected_upkeep"]`, `["projected_tax"]`, `["trader_quota_left", visit, good]`, and `["listing_avail", seat, good]`, plus compact wake diagnostics for dead signals (`>= 5d` false), raw-chain capacity deficits, and Library entry firing reliability (`success_rate`, `nodes`) inside the constant `WAKE_BYTES = 32,000` ceiling.
3. **Continuous Regression Gate:**
   - Run [`failure_atlas_miner.py`](failure_atlas_miner.py) on every new E-12 and SFT evaluation batch (`N in {1, 3, 5, 10, 20, 50}`) as a mandatory 6-axis institutional health check alongside `eridu/audit.py` and Act II `machine_only.py --to 400`.
