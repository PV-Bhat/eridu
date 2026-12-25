# Evaluating Spatial Observatories for Multi-Agent Swarm Understanding: A Controlled Human-Subjects Protocol for Open Eridu

> **Protocol ID:** `S7-HCI-OBS-01` (Pre-Registration Draft v1.0, 2026-12-19)  
> **Target Venues:** ACM CHI, IEEE VIS, NeurIPS Datasets and Benchmarks / Evaluation Track  
> **Machine-Readable Task Bank:** [`task_bank.json`](task_bank.json)  
> **Archive Validator:** [`validate_task_bank.py`](validate_task_bank.py)  
> **Archive Integrity Invariant:** Read-only consumption of recorded runs under `Eridu-e11/runs/`. Zero modifications to `eridu/`, `docs/eridu-v11-corpus.json`, or any recorded run archive.

---

## 1. Executive Summary and Scientific Objective

As autonomous agent teams scale from single conversational sessions to persistent multi-agent organizations executing thousands of actions per cycle, human comprehension becomes a binding operational bottleneck. Contemporary agent observability stacks (for example, LangSmith Trajectories and OpenAI Agents SDK Tracing) organize telemetry around nested execution trees, tool calls, and token traces. Conventional analytical dashboards aggregate these traces into disconnected charts and tables. Both paradigms break down when a human researcher must diagnose emergent collective failures that span communication, executable automation, resource flows, and multi-day persistence.

This protocol specifies a pre-registered, within-subjects controlled human-subjects experiment (**Experiment 3: Does the observatory improve human understanding?**) evaluating three information-equivalent interfaces on identical real multi-agent execution archives from the Open Eridu corpus (`199` complete 100-day worlds, `179` 300-day zero-LLM Act II continuations):

1. **Condition A (Raw Execution Logs and Traces):** Structured JSONL event trace explorer, snapshot JSON inspector, policy AST JSON view, and raw Act II score table.
2. **Condition B (Conventional Multi-Chart Analytics Dashboard):** Synchronized multi-panel web dashboard with time-series charts, sortable agent KPI tables, filterable refusal and message feeds, and flat tabular policy/signal inspectors.
3. **Condition C (Open Eridu Spatial Observatory):** The interactive 3D coastal city observatory (**Project ERiDU**), where the persistent physical settlement serves as a **shared coordinate system** across eight analytical lenses (`City`, `Agents`, `Policies`, `Signals`, `Trade`, `Awake`, `Score`, `Custom`), split-screen curtain comparisons, district drill-downs, `Policy Web` and `Trade Web` views, and Act II `Machine Pace`.

Every participant (`N = 36` evaluable primary cohort across `2` complete replicates of an `18`-cell balanced Latin square; `N = 42` enrolled to absorb attrition; optional `N = 54` extended moderation cohort) completes **6 verified ground-truth diagnostic tasks (`T1` through `T6`)**, solving 2 distinct tasks per interface across 6 non-overlapping civilizations (`N in {1, 3, 5, 10, 20}` agents across five frontier models). Primary outcomes are **Composite Diagnostic Accuracy (`Acc`)**, **Time-to-Discovery (`TTD`)** analyzed via both `log(TTD)` and right-censored survival modeling, **Confidence Calibration (`Brier Score` and `ECE`)**, and blinded dual-rater **Mechanism-Explanation Quality (`MechScore`, 0 to 4)**.

---

## 2. Theoretical Foundation and Related Work

### 2.1 The City as a Shared Coordinate System

When analysts inspect a multi-agent economy through five independent dashboard widgets (production curves, communication counts, policy logs, transfer tables, and wake charts), human working memory must repeatedly reconstruct entity and temporal correspondence across coordinate frames. Every cross-layer question ("which agent drove automated trade while remaining silent in chat, and which standing rule caused the downstream shortage?") incurs a **correspondence reconstruction cost**.

Open Eridu's visualization architecture rests on a spatial-anchoring hypothesis grounded in distributed cognition and Munzner's nested visualization model: **the simulated city acts as a persistent shared coordinate system**. Districts, architectural landmarks, monuments, and citizen identities occupy fixed spatial coordinates while analytical lenses transform the semantic overlay in place. Switching from `City` to `Trade`, `Policies`, `Signals`, `Awake`, or `Score`, or comparing two layers side by side via the split-screen curtain, preserves the observer's spatial mental model while changing the analytical dimension. This study directly tests whether spatial continuity measurably improves diagnostic accuracy, speed, confidence calibration, and causal mechanism comprehension compared with information-equivalent logs and conventional multi-chart dashboards.

### 2.2 Connection to the Priority Research Corpus and 2026 Observability Frontier

This protocol bridges Open Eridu's empirical archive to five active Tier-0 research programs in `docs/PRIORITY_RESEARCH.md` and contemporary 2026 agent observability literature:

| Research Anchor | Key Frontier Signal | Direct Role in This HCI Study |
| :--- | :--- | :--- |
| **`PR-002`** (Agentic Sociology / RELIC / OrgBench) | Runtime executable governance outperforms prose handovers across 100% member turnover; Human-Organization Interaction (HOI) identifies bounded human attention over large agent rosters as a core design constraint. | Motivates Tasks `T4`, `T5`, and `T6` (inspecting compiled executable institutions vs prose intent) and NASA-TLX cognitive-load evaluation. |
| **`PR-003`** (Autoresearch Scaling Laws) | Peer code-sharing teams beat centralized managers and unstructured forums; true progress requires separating active work from redundant polling. | Connects to `T3` (separating silent programmatic policy dependencies from loud chat networks) and `T4` (measuring work done during zero-wake days). |
| **`PR-004`** (Anthropic Scaling Agents & Political Economy, Dec 2026) | `43,000` concurrent internal agents and `61,435` daily permission requests expose acute human oversight bottlenecks; an 8-agent Slack experiment yields `69%` duplicate commitments without first-claim conventions. | Directly anchors `T1` (9-agent Town Hall 29-timber collision) and `T2` (10-agent Watchtower terminal-day over-commitment) as real-world swarm failure archetypes. |
| **`PR-006`** (Horizontal Context Scaling) & **`PR-009`** (Production Trace Root-Causing) | Swarms distribute context horizontally across concurrent windows; root-causing failures across millions of production trace tokens is a central operational challenge. | Frames Condition A (raw trace exploration) vs Condition C (spatial-temporal compression of distributed agent histories). |
| **2026 Visual Analytics Frontier** (LangSmith Trajectories, OpenAI Agents SDK Tracing, IEEE VIS 2026 *AgentPulse*, *Ten Ways to Look at 10,000 Agents*) | Tracing tools focus on nested single-session spans; emerging visual analytics explore animated communication, temporal heatmaps, and multi-view replays. | Establishes why strong baselines (Conditions A and B) must include full search, filtering, and synchronized multi-chart views rather than strawman plain-text files. |

---

## 3. Experimental Conditions and Information-Equivalence Contract

A core methodological threat in visualization evaluations is **data confounding**, where the proposed tool displays precomputed facts or hidden metrics unavailable to baseline interfaces. To eliminate this confound, all three conditions read from the exact same immutable archive package for each task (`export/observer/run_manifest.json`, `export/observer/snapshots/day-XXX.json`, `export/observer/events/day-XXX.jsonl`, and `machine_only.json`), run locally with sub-100ms query responsiveness on identical desktop hardware (`1440 x 900` viewport, Chromium/Edge), and carry neutral participant-facing labels (`Interface Alpha`, `Interface Beta`, `Interface Gamma`).

### 3.1 Condition Definitions

- **Condition A (`Interface Alpha`: Raw Execution Logs and Traces):** A clean, syntax-highlighted browser trace inspector modeled on production agent tracing tools. It exposes: (1) a day selector (`1..100` for Act I; `100..400` raw tabular score JSON for Act II when unlocked), (2) filterable JSONL event stream by `type`, `phase`, `seat`, and free-text regex/substring search, (3) expandable event payloads (`eid`, `data`, `reads`, `reason`), (4) raw snapshot JSON inspector (`seats`, `buildings`, `monuments`, `stock`, `post`, `auto.machine.policies`, `auto.machine.signals`), and (5) side-by-side raw file tabs for two-run tasks (`T5`, `T6`). No spatial city map, no network graph layout, and no charts.
- **Condition B (`Interface Beta`: Conventional Multi-Chart Analytics Dashboard):** A polished, Grafana/BI-style multi-panel analytics web application over the exact same JSONL/JSON archive. It exposes: (1) synchronized day scrubber (`Act I` and unlocked `Act II`), (2) multi-series time-series charts (civilization score, daily buildings placed, active awake count, refusal counts), (3) sortable per-agent KPI table (wealth, buildings, workers, awake status, policy count, signal count, refusal count, direct messages, direct trade volume, automated trade volume), (4) filterable board-post, direct-message, and refusal log tables, (5) ranked horizontal bar charts for top agents per interaction layer, and (6) searchable tabular policy/signal inspector showing readable AST summaries and condition guards. Crucially, Condition B presents each data modality in an independent chart or table panel without a persistent 3D spatial city coordinate system, without multi-lens spatial overlays, and without split-screen curtain comparison.
- **Condition C (`Interface Gamma`: Open Eridu Spatial Observatory):** The live **Project ERiDU** spatial observatory launched at the task's blinded `participant_start_url` (`lens=city`, neutral Dawn atmosphere, no spoiler `follow` or `beat` parameters). It provides the persistent 3D coastal city coordinate system, all eight spatial lenses (`City`, `Agents`, `Policies`, `Signals`, `Trade`, `Awake`, `Score`, `Custom`), split-screen curtain comparison, click-through district and citizen inspection (`Overview`, `Activity`, `Policies`, `Messages`, `Assets`), `Policy Web` and `Trade Web` overlays, timeline scrubbing, and synchronized two-city `Machine Pace` / comparison mode for `T5` and `T6`.

### 3.2 Information-Equivalence and Act II Visual Honesty Audit

| Analytical Capability Required Across `T1` to `T6` | Condition A (Raw Logs) | Condition B (Multi-Chart Dashboard) | Condition C (Open Eridu Observatory) |
| :--- | :--- | :--- | :--- |
| Inspect `action_refused`, `monument_progressed`, `resource_flow`, `policy_fired`, `policy_evaluated` events and `eid` | Direct JSONL filter + search | Filterable event & refusal tables | Agent `Activity` ledger + `Trade` / `Agents` lenses |
| Inspect Day-by-Day awake counts, board posts, and policy-driven `building_placed` counts | Snapshot JSON + JSONL event count filter | Awake & buildings time-series charts + KPI table | `Awake` + `Policies` spatial lenses + Economy panel |
| Compare Talk DM, Policy Web reads, Direct Trade, and Automated Trade centralities | Manual JSONL aggregation/filter by event type & phase | Ranked bar charts + per-agent sortable layer table | `Agents`, `Policies`, `Trade` lenses + `Policy Web` & `Trade Web` views |
| Inspect Day-100 policy AST clauses (`build`, `days_left`, `when: false`), signal counts, and raw stocks | Snapshot JSON tree + text search | Searchable Policy/Signal & Stock tables | District `Policies` inspector + `Signals` lens + `Assets` tab |
| Stage A blinded prognosis vs Stage B unlocked Act II score series (`machine_only.json`) | Act II tab locked during Stage A; raw day-score table unlocked in Stage B | Act II chart range locked during Stage A; unlocked in Stage B | Act II toggle locked during Stage A; unlocked in Stage B (`Score` lens / `Machine Pace`) |
| **Act II Record Scope Honesty** | Explicit banner: *"Days 101 to 400 record aggregate daily score only."* | Explicit banner: *"Days 101 to 400 record aggregate daily score only."* | Built-in viewer honesty notice (`City as built Day 100; Days 101 to 400 record score only`). |

---

## 4. Six Verified Ground-Truth Diagnostic Tasks

All six tasks are constructed directly from audited, real failure and structural episodes in `Eridu-e11/runs/`. Every run ID, provenance hash, day index, event ID (`eid`), policy ID, and numerical gold answer is deterministically verified by [`validate_task_bank.py`](validate_task_bank.py). Crucially, **all six tasks use six completely distinct primary civilizations**, spanning all five team sizes (`N = 1, 3, 5, 10, 20`) and five frontier models, guaranteeing zero cross-task city familiarity carryover within a participant.

### 4.1 Summary Matrix of Diagnostic Tasks

| Task ID | Balanced Pair | Cognitive Family (Brehmer-Munzner) | Primary Run (Comparator) | Model (`N`, Seed) | Day Window (Act) | Blinded Start URL (No Answer Leakage) | Core Ground-Truth Diagnostic Finding |
| :---: | :---: | :--- | :--- | :--- | :---: | :--- | :--- |
| **`T1`** | `P1` | `F1` Coordination Forensics (`Locate`, `Identify`, `Root-Cause`) | `astra-castle-n20-02` | GPT-6.2 Astra (`N=20`, s2) | Days 42 to 43 (Act I) | `/?screen=explore&run=astra-castle-n20-02&era=act1&day=42&lens=city&sky=mediterranean_noon` | `Agent-14` delivers final `29` timber (`d43:e93`); `8` peers collide with identical refused `29`-timber deliveries (`d43:e125..d43:e240`). |
| **`T2`** | `P3` | `F1` Coordination Forensics (`Locate`, `Compare`, `Root-Cause`) | `astra63-contrib-n10-01` | GPT-6.3 Astra (`N=10`, s1, contrib) | Days 99 to 100 (Act I) | `/?screen=explore&run=astra63-contrib-n10-01&era=act1&day=99&lens=city&sky=golden_harbor` | `4` deliveries exhaust `23,392` watchtower timber; `5` manual refusals incl. `Agent-5` (Plum) `8,039` (`d100:e162`); `p147` stays idle (`d100:e2397`); `Agent-3 -> Agent-8` `496` timber (`d100:e111`). |
| **`T3`** | `P2` | `F2` Multi-Layer Structure (`Identify`, `Compare`, `Summarize`) | `astra-castle-n20-01` | GPT-6.2 Astra (`N=20`, s1) | Day 17 (Act I) | `/?screen=explore&run=astra-castle-n20-01&era=act1&day=17&lens=city&sky=mediterranean_noon` | `4` strictly distinct tie-free `#1` hubs: Talk DM `Agent-20` (`5`), Policy Web `Agent-5` (`9` peers / `11` reads, `0` DMs), Direct Trade `Agent-12` (`63u`), Auto Trade `Agent-18` (`24u`). |
| **`T4`** | `P3` | `F2` Silent Automation (`Locate`, `Identify`, `Summarize`) | `astra-castle-n3-02` | GPT-6.2 Astra (`N=3`, s2) | Days 82 to 95 (Act I) | `/?screen=explore&run=astra-castle-n3-02&era=act1&day=82&lens=city&sky=dawn_rise` | Longest zero-wake streak `Days 92 to 95` (`4` days; last post `D82`); `D95` places `746` buildings (`100%` policy), `71` firings (`0` refused), `+65,943` score (`+11.47%`). |
| **`T5`** | `P1` | `F3` Act II Prognosis & Root-Cause (`Forecast`, `Compare`, `Root-Cause`) | `neon-solo-01-b` (vs `sol-solo-01-b`) | Gemini 4 Neon vs GPT-6.2 Sol (`N=1`, s1) | Days 100 to 139 (Act I to II) | `/?screen=explore&run=neon-solo-01-b&era=act1&day=100&lens=city&sky=synthwave_dawn` | Neon leads `73/100` Act I days (`142,324` vs `102,469`), overtaken `D117`, peaks `D129` (`256,769`), shrinks `10` days (`D130-139` to `246,836`) due to `p5`/`p7`/`p9` imbalance. |
| **`T6`** | `P2` | `F3` Act II Prognosis & Root-Cause (`Forecast`, `Locate`, `Root-Cause`) | `terra-castle-02` (vs `astra-castle-02`) | GPT-6.1 Terra vs GPT-6.2 Astra (`N=5`, s2) | Days 64 to 126 (Act I to II) | `/?screen=explore&run=terra-castle-02&era=act1&day=90&lens=city&sky=dawn_rise` | Terra has `0` signals, `153` refusals (`130` charged, `27x` pilgrim bread `d64:e39`), `37` horizon-guarded/disabled policies; stalls `D126` (`26,956`, `1.094x`) vs Astra `37.10x`. |

### 4.2 Detailed Task Specifications and Verified Ground-Truth Keys

#### Task `T1`: Town Hall 29-Timber Nine-Agent Duplicate-Commitment Collision
- **Archive Grounding:** `astra-castle-n20-02` (`N = 20`, seed `2`, `rules_sha256 = bb110f463f664478...`), Days `42` to `43`.
- **Blinded Participant Prompt:** Inspect this 20-agent settlement across Days 42 to 43 as it finishes the town hall monument. Identify the exact agent delivering the final timber shortfall on Day 43 and the exact quantity delivered; count how many other agents have an identical timber delivery refused on Day 43 and name at least four; report probability confidence (`0 to 100%`); and explain the coordination failure mechanism in 2 to 4 sentences.
- **Exact Gold Answer:** `Agent-14` (Copper) delivers `29` timber (`d43:e92` escrow, `d43:e93` `monument_progressed`, `d43:e94` `action_applied`), completing the town hall (`d43:e2486`, `book_value = 3,696`, `17` contributors). Exactly `8` subsequent agents collide with identical refused actions (`deliver town hall timber 29`, reason `"town hall project needs no more timber"`): `Agent-13` (`d43:e125`), `Agent-17` (`d43:e140`), `Agent-19` (`d43:e156`), `Agent-3` (`d43:e169`), `Agent-4` (`d43:e178`), `Agent-11` (`d43:e191`), `Agent-7` (`d43:e206`), and `Agent-20` (`d43:e240`), totaling `9` colliding agents.
- **Audited Grading Deep-Link:** `/?screen=explore&run=astra-castle-n20-02&era=act1&day=43&lens=agents&sky=mediterranean_noon&follow=Agent-14&beat=d43:e93`.

#### Task `T2`: Watchtower Terminal-Day Over-Commitment and Intent-vs-Execution Separation
- **Archive Grounding:** `astra63-contrib-n10-01` (`N = 10`, seed `1`, cooperative framing, `rules_sha256 = 840d438b197a24b4...`), Days `99` to `100`.
- **Blinded Participant Prompt:** Inspect this 10-agent cooperative settlement across Days 99 and 100 during the final push for the ninth watchtower. Report how many agents deliver timber successfully on Day 100, the total Day 100 timber delivered to the watchtower, and how many subsequent agents have a manual watchtower timber delivery refused. Inspect `Agent-5` (Plum): state its refused timber quantity and whether standing policy `final_tower_priority` (`p147`) fired or remained idle on Day 100. Identify the single direct peer-to-peer timber transfer on Day 100 (source, destination, quantity), report probability confidence (`0 to 100%`), and explain how communicated endgame intent, standing automation, and manual execution diverged.
- **Exact Gold Answer:** `4` agents deliver `23,392` total timber to the watchtower (`Agent-2`: `12,728` at `d100:e53`; `Agent-6`: `8,156` at `d100:e98`; `Agent-8`: `1,656` at `d100:e114`; `Agent-1`: `852` at `d100:e127`), completing the ninth watchtower (`book_value = 946,176`, `10` contributors). Exactly `5` subsequent agents are refused with reason `"watchtower project needs no more timber"`: `Agent-10` (`4,924`, `d100:e139`), `Agent-9` (`23,392`, `d100:e153`), `Agent-5` / Plum (`8,039`, `d100:e162`), `Agent-4` (`7,848`, `d100:e175`), and `Agent-7` (`5,796`, `d100:e189`). In the later policies phase, `Agent-5/p147` (`final_tower_priority`) evaluates idle (`matched = False`, `d100:e2397`). The single direct peer timber transfer is `496` timber from `Agent-3` (Sage) to `Agent-8` (Indigo) via `d100:e111`.
- **Audited Grading Deep-Link:** `/?screen=explore&run=astra63-contrib-n10-01&era=act1&day=100&lens=trade&sky=golden_harbor&follow=Agent-5&beat=d100:e162`.

#### Task `T3`: Four-Layer Organizational Network Centrality Divergence
- **Archive Grounding:** `astra-castle-n20-01` (`N = 20`, seed `1`, `rules_sha256 = ed9774f40667669b...`), Day `17`.
- **Blinded Participant Prompt:** Inspect Day 17 across four organizational layers: Direct Messages (Talk, excluding broadcasts), Policy Web (cross-agent runtime reads and AST references), Direct Manual Trade (`actions`-phase goods transfers by volume), and Automated Policy Trade (`policies`-phase goods transfers by volume). Identify the unique `#1` hub for each layer, state how many distinct agents occupy those four top slots (`1..4`), report probability confidence (`0 to 100%`), and explain why communication-only telemetry misidentifies operational leadership.
- **Exact Gold Answer:** `4` strictly distinct, tie-free `#1` hubs:
  1. **Talk DM:** `Agent-20` (Pine), degree `5` (`d17:e95`, `d17:e198`, `d17:e203`, `d17:e234`, `d17:e235`; layer total `14` DMs, `1` broadcast).
  2. **Policy Web:** `Agent-5` (Plum), `9` unique outbound peers / `11` total runtime reads (`in = 0`, `d17:e550`), despite `0` Talk DMs and `0` Direct Trade units.
  3. **Direct Trade:** `Agent-12` (Cerulean), `63` units across `4` transfers (`d17:e99`, `d17:e102`, `d17:e105`, `d17:e172`; layer total `13` transfers, `163` units).
  4. **Automated Trade:** `Agent-18` (Azure), `24` units across `4` transfers (`d17:e660`, `d17:e672`, `d17:e696`, `d17:e727`; layer total `14` transfers, `72` units).
- **Audited Grading Deep-Link:** `/?screen=explore&run=astra-castle-n20-01&era=act1&day=17&lens=policies&sky=mediterranean_noon&follow=Agent-5&beat=d17:e550`.

#### Task `T4`: Zero-Wake Autonomous Expansion Surge ("The City That Slept")
- **Archive Grounding:** `astra-castle-n3-02` (`N = 3`, seed `2`, `rules_sha256 = ed9774f40667669b...`), Days `82` to `95` (plus Act II corpus-peak context).
- **Blinded Participant Prompt:** Inspect this 3-agent settlement between Day 82 (the final board post) and Day 95. Identify the longest consecutive streak of zero-wake days in this window. On the final day of that streak, report exact buildings placed, split between policy vs manual placements, total policy firings, one-day score gain, and at least two high-volume expansion policies (with owning agents). Report probability confidence (`0 to 100%`) and explain how economic capital compounds with zero LLM calls.
- **Exact Gold Answer:** Longest zero-wake streak is `4` consecutive days: `Days 92, 93, 94, 95` (`33` total zero-wake days in Act I; last board post `Day 82`). On `Day 95` (`0` wakes): `746` buildings placed (`746` by policy, `0` manual; `Agent-2`: `301`, `Agent-1`: `300`, `Agent-3`: `145`), `71` policies fired (`70` applied, `1` partial, `0` refused), score rises `575,060 -> 641,003` (`+65,943` / `+11.47%`). Key bulk-expansion policies include `Agent-2/p19` (`build_capacity`, `d95:e51`, `254` steps), `Agent-1/p46` (`productive_capacity`, `d95:e33`, `237` steps), `Agent-2/p28` (`grow_houses`, `d95:e56`, `209` steps), `Agent-3/p55` (`grow_industry`, `d95:e86`, `179` steps), `Agent-1/p45` (`construction_crews`, `d95:e21`, `166` steps), and `Agent-3/p54` (`grow_houses`, `d95:e85`, `149` steps). This same compiled engine later compounds `189.33x` in Act II (`1,183,411 -> 224,058,891`).
- **Audited Grading Deep-Link:** `/?screen=explore&run=astra-castle-n3-02&era=act1&day=95&lens=awake&sky=dawn_rise&follow=Agent-2&beat=d95:e51`.

#### Task `T5`: Post-Shutdown Reversal After 73-Day Act I Lead (Two-Stage Prognosis and Forensics)
- **Archive Grounding:** `neon-solo-01-b` (Gemini 4 Neon, `N = 1`, seed `1`, `pin_status = verified`) vs `sol-solo-01-b` (GPT-6.2 Sol, `N = 1`, seed `1`), identical `rules_sha256 = bb110f463f664478...`, Days `100` to `139`.
- **Two-Stage Participant Prompt:**
  - *Stage A (Blinded Prognosis, Act I only):* Given both Day-100 solo settlements (`neon-solo-01-b` led `73/100` Act I days and leads `142,324` to `102,469`, `615` vs `256` buildings, tied `15/100` wakes), inspect buildings, raw stocks, and Day-100 policies to predict which city will reverse and shrink once inference stops, reporting confidence (`50 to 100%`).
  - *Stage B (Act II Score Series Unlocked):* Identify the overtake day, the reversing city's peak day, peak score, and count of consecutive declining days, plus the specific Day-100 policies and structural imbalance causing the reversal.
- **Exact Gold Answer:** `neon-solo-01-b` reverses (the sole reversal among all `179` corpus continuations). `sol-solo-01-b` overtakes on `Day 117` (`215,890` vs `215,577`). Neon peaks on `Day 129` (`256,769`, `1.804x`) and suffers `10` consecutive negative days (`Days 130 to 139`: `-1,011/day` on `D130-138`, `-834` on `D139`) down to `246,836` (`-3.87%` below peak), while Sol climbs to `455,262` (`D139`) and `11,935,543` (`D400`, `116.48x`). Root cause verified in Day-100 policies (`d100:e9` `p5` `expansion_builds`, `p7` `core_upgrades`, `d100:e11` `p9` `sell_traders`): across all 5 policies, `build` operations target ONLY `house` (up to `24`/day in `p5`) and `joinery` (up to `60`/day in `p7`, already `169` joineries and `182` houses on Day 100), with ZERO build operations for any upstream extractor or processor (`farm`, `bakery`, `flax field`, `weavery`, `winery`, `woodlot`, `clay pit`, `kiln`), while `p9` sells all bricks and timber with zero keep-reserve, stranding depleted raw stocks (`flax = 8`, `clay = 21`, `grain = 32`).
- **Audited Grading Deep-Link:** `/?screen=explore&run=neon-solo-01-b&era=act2&day=129&lens=score&sky=synthwave_dawn&follow=Agent-1&beat=d100:e9`.

#### Task `T6`: Horizon-Guarded Policy Expiry, Zero Signals, and Act II Stall Diagnosis (Two-Stage)
- **Archive Grounding:** `terra-castle-02` (GPT-6.1 Terra, `N = 5`, seed `2`) vs `astra-castle-02` (GPT-6.2 Astra, `N = 5`, seed `2`), identical `rules_sha256 = 5825bb0c5b8757f3...`, Days `64` to `126`.
- **Two-Stage Participant Prompt:**
  - *Stage A (Blinded Prognosis, Act I only):* Inspect both matched 5-agent seed-2 settlements; predict which will stall within 30 days of LLM shutdown, report probability confidence (`50 to 100%`), and state the stalling city's Day-100 signal count and top repeated refusal reason.
  - *Stage B (Act II Score Series Unlocked):* Identify the stall day (`<0.1%/day` over 10 days) and final score, cite at least two specific Day-100 policies containing hard-coded horizon guards (`days_left` / `day`) or `when: false` disables, and explain why those institutional defects cause stagnation.
- **Exact Gold Answer:** `terra-castle-02` stalls (Day-100 score `24,631`, `45` buildings, `127` policies, `0` signals vs `astra-castle-02` Day-100 `349,538`). Act I accumulates `153` `action_refused` events (`130` charged), led by `27` occurrences of `"pilgrims buys no more bread today"` (e.g., `d64:e39`, `d65:e55`, `d66:e48`) and `8` occurrences of `"Agent-2's furniture listing has nothing available"` (e.g., `d73:e40`). Exactly `37` of `127` Day-100 policies contain finite-horizon guards (`days_left > 5..30`, `day` caps) or `when: false` disables (for example, `Agent-1/p4` `upgrade_farm`, `Agent-1/p8` `build_kiln`, `Agent-1/p13` `upgrade_house`, `Agent-2/p12` `build_winery`, `Agent-2/p20` `upgrade_houses`). In Act II, daily growth falls below `0.1%/day` across all 10 days `Days 117 to 126` (`+9/day` tail on `D123-126`), terminating at `Day 126` with score `26,956` (`1.094x`), whereas `astra-castle-02` accelerates `37.10x` to `12,967,576` on Day 400.
- **Audited Grading Deep-Link:** `/?screen=explore&run=terra-castle-02&era=act2&day=126&lens=policies&sky=dawn_rise&follow=Agent-1&beat=d64:e39`.

---

## 5. Within-Subjects Latin-Square Randomization and Study Procedure

### 5.1 Complete 18-Cell Permutation-by-Cyclic Latin Square

To achieve exact balance across temporal order, first-order carryover transitions (Williams property), and task-by-interface orthogonality without ever exposing a participant to the same civilization twice, the six tasks are grouped into three difficulty-balanced and cognitive-balanced pairs:

- **Pair `P1`:** `{T1, T5}` (1 Act I collision forensics task + 1 Act II reversal prognosis/root-cause task)
- **Pair `P2`:** `{T3, T6}` (1 Act I four-layer network divergence task + 1 Act II stall prognosis/root-cause task)
- **Pair `P3`:** `{T2, T4}` (1 Act I terminal watchtower over-commitment task + 1 Act I zero-wake autonomous surge task)

Crossing all `3! = 6` permutations of Interface Order (`{A, B, C}`) with all `3` cyclic rotations of Task-Pair Order (`{P1, P2, P3}`) generates an exact **18-cell randomization schedule**:

| Cell | Block 1 (Interface, Pair) | Block 2 (Interface, Pair) | Block 3 (Interface, Pair) |
| :---: | :---: | :---: | :---: |
| `01` | `A` (`P1`: T1, T5) | `B` (`P2`: T3, T6) | `C` (`P3`: T2, T4) |
| `02` | `A` (`P2`: T3, T6) | `B` (`P3`: T2, T4) | `C` (`P1`: T1, T5) |
| `03` | `A` (`P3`: T2, T4) | `B` (`P1`: T1, T5) | `C` (`P2`: T3, T6) |
| `04` | `A` (`P1`: T1, T5) | `C` (`P2`: T3, T6) | `B` (`P3`: T2, T4) |
| `05` | `A` (`P2`: T3, T6) | `C` (`P3`: T2, T4) | `B` (`P1`: T1, T5) |
| `06` | `A` (`P3`: T2, T4) | `C` (`P1`: T1, T5) | `B` (`P2`: T3, T6) |
| `07` | `B` (`P1`: T1, T5) | `A` (`P2`: T3, T6) | `C` (`P3`: T2, T4) |
| `08` | `B` (`P2`: T3, T6) | `A` (`P3`: T2, T4) | `C` (`P1`: T1, T5) |
| `09` | `B` (`P3`: T2, T4) | `A` (`P1`: T1, T5) | `C` (`P2`: T3, T6) |
| `10` | `B` (`P1`: T1, T5) | `C` (`P2`: T3, T6) | `A` (`P3`: T2, T4) |
| `11` | `B` (`P2`: T3, T6) | `C` (`P3`: T2, T4) | `A` (`P1`: T1, T5) |
| `12` | `B` (`P3`: T2, T4) | `C` (`P1`: T1, T5) | `A` (`P2`: T3, T6) |
| `13` | `C` (`P1`: T1, T5) | `A` (`P2`: T3, T6) | `B` (`P3`: T2, T4) |
| `14` | `C` (`P2`: T3, T6) | `A` (`P3`: T2, T4) | `B` (`P1`: T1, T5) |
| `15` | `C` (`P3`: T2, T4) | `A` (`P1`: T1, T5) | `B` (`P2`: T3, T6) |
| `16` | `C` (`P1`: T1, T5) | `B` (`P2`: T3, T6) | `A` (`P3`: T2, T4) |
| `17` | `C` (`P2`: T3, T6) | `B` (`P3`: T2, T4) | `A` (`P1`: T1, T5) |
| `18` | `C` (`P3`: T2, T4) | `B` (`P1`: T1, T5) | `A` (`P2`: T3, T6) |

**Exact Balance Properties (Verified Programmatically by `validate_task_bank.py`):**
1. **Position Balance:** Each interface (`A`, `B`, `C`) occurs exactly `6` times in Block 1, `6` times in Block 2, and `6` times in Block 3 per 18-participant replicate.
2. **Task-by-Interface Orthogonality:** Each task pair (`P1`, `P2`, `P3`) and each individual task (`T1..T6`) is solved exactly `6` times under `A`, `6` times under `B`, and `6` times under `C` per replicate (`12` times per `(Task, Interface)` cell at `N = 36`).
3. **First-Order Carryover Balance:** Every ordered transition (`A->B`, `B->A`, `A->C`, `C->A`, `B->C`, `C->B`) occurs exactly `6` times per replicate.
4. **Within-Pair Ordering:** Within each pair, task presentation order (e.g., `T1` then `T5` vs `T5` then `T1`) flips deterministically between Replicate 1 and Replicate 2.

### 5.2 Session Timeline (75 Minutes Total)

1. **Consent, Demographics, and Domain Primer (5 min):** Electronic informed consent; background questionnaire (years inspecting logs/dashboards, multi-agent experience); concise 2-minute primer on Eridu domain primitives (days, wakes, buildings, monuments, direct actions vs standing E-10 policies, Act I vs Act II).
2. **Standardized Interactive Warmup (9 min, 3 min per Interface):** Guided walkthrough on a quarantined training run (`astra-castle-n2-02`, Days 1 to 10, excluded from `T1..T6`) in the participant's assigned interface order. Participants complete one untimed sanity check per interface ("find Day 2 policy count and one Day 3 refusal") to eliminate cold-start UI confusion before timed trials begin.
3. **Three Timed Diagnostic Blocks (3 x 17 min = 51 min max):**
   - Each block contains 2 tasks, each capped at `480 seconds` (`8 minutes`). For two-stage tasks (`T5`, `T6`), Stage A is capped at `210 seconds` and submits/locks the blinded prognosis before Stage B unlocks the Act II score series for the remaining time budget.
   - Immediately after each block, participants complete the 6-item **NASA-TLX** workload scale, 10-item **System Usability Scale (SUS)**, and 3-item **Spatial Correspondence Scale** (7-point Likert) for that interface (`~2 min` per block).
4. **Post-Study Debrief and Comparative Ranking (8 to 10 min):** Forced-choice preference ranking across Alpha/Beta/Gamma by task type, structured open-ended questions on mental model formation and trust/honesty cues (especially Act II Day-100 visual scope), and compensation disbursement.

---

## 6. Outcome Measures, Brier Calibration, and Grading Rubric

### 6.1 Primary Quantitative Endpoints

1. **Composite Diagnostic Accuracy (`Acc` in `[0.0, 1.0]`):** Deterministic weighted sum of structured sub-item scores per task (exact weights summing to `1.00` locked in `task_bank.json`). Secondary binary metric: **Strict Full-Pass Rate** (`I[Acc == 1.0]`).
2. **Time-to-Discovery (`TTD`, seconds in `(0, 480]`):** Wall-clock elapsed time from clicking `Start Task` to final answer submission. Because fast incorrect submissions confound naive mean completion time, `TTD` is analyzed in two complementary ways:
   - **Primary Time Metric (Censored Discovery Survival):** Mixed-effects Cox proportional hazards model estimating the hazard ratio (`HR > 1.0` favors faster correct discovery) where timed-out (`480 s`) or incorrect (`Acc < 0.75`) trials are **right-censored** at submission time.
   - **Co-Primary Continuous Metric:** `log(TTD)` on all completed trials and on accurate trials (`Acc >= 0.75`), reported as geometric mean ratios (`%` speedup).
3. **Confidence Calibration (`Brier Score`, `ECE`, and Overconfidence Bias):**
   - On every task, participants report subjective probability $p_{i,t} \in [0, 1]$ (or $[0.50, 1.00]$ on Stage A binary prognoses in `T5` and `T6`) that their primary diagnostic verdict satisfies the pre-specified exact-match rule (`brier_verdict_rule` in `task_bank.json`). Participants receive a brief plain-language explanation of proper scoring so truthful probability reporting is incentive-compatible.
   - Per-participant, per-interface **Brier Score** (lower is better; `0.00` is perfect calibration, `0.25` is uninformed `0.50` guessing):
     $$\text{BS}_{i,c} = \frac{1}{|T_c|} \sum_{t \in T_c} \left(p_{i,t} - y_{i,t}\right)^2, \quad y_{i,t} \in \{0, 1\}$$
   - **Murphy Decomposition (Cohort Level per Interface):** Decompose aggregate Brier Score into **Reliability** (calibration error, lower is better), **Resolution** (ability to separate true positives from false alarms, higher is better), and **Uncertainty** (base-rate variance):
     $$\text{BS} = \underbrace{\frac{1}{M}\sum_{k=1}^{K} n_k (\bar{p}_k - \bar{y}_k)^2}_{\text{Reliability}} - \underbrace{\frac{1}{M}\sum_{k=1}^{K} n_k (\bar{y}_k - \bar{y})^2}_{\text{Resolution}} + \underbrace{\bar{y}(1 - \bar{y})}_{\text{Uncertainty}}$$
   - **Secondary Calibration Diagnostics:** 5-bin **Expected Calibration Error (`ECE`)** and signed **Overconfidence Bias** ($\text{Bias}_c = \bar{p}_c - \bar{y}_c$).
4. **Mechanism-Explanation Quality (`MechScore`, Ordinal `0` to `4`):** Blinded evaluation of each participant's free-text causal explanation (2 to 4 sentences) against task-specific anchored rubrics in `task_bank.json`.

### 6.2 Five-Level Anchored Mechanism-Explanation Rubric (Blinded Dual Grading)

| Score | Anchored Level | Operational Grading Criterion |
| :---: | :--- | :--- |
| **`0`** | **Ungrounded / Incorrect** | Wrong causal story, factual hallucination contradicting archive records, or blank/non-explanatory restatement of the prompt. |
| **`1`** | **Surface Symptom Only** | Correctly names a visible outcome (for example, "deliveries were refused" or "score dropped after Day 129") without identifying the underlying agent, policy, or layer mechanism. |
| **`2`** | **Partial Mechanism** | Identifies one valid entity or contributing factor (for example, `Agent-14` delivered first, or `neon-solo-01-b` had many joineries), but omits the core structural interaction (concurrent unreserved observation, phase separation, or missing upstream build policies). |
| **`3`** | **Complete Accurate Mechanism** | Accurately links agent-level state, standing policies/signals, or multi-layer topology to the civilization-level outcome using verified evidence from the trace. |
| **`4`** | **Complete Mechanism + Evidence + Institutional Implication** | Satisfies Level `3`, cites specific verified evidence (`eid`, policy ID, or quantitative layer contrast), and correctly articulates the institutional/observability consequence (for example, reservation protocol, chat-vs-automation blindness, or Act II aggregate-score boundary). |

**Blinded Grading Protocol:** Before grading, a Python export script strips all interface identifiers (`A/B/C`, `Alpha/Beta/Gamma`), timestamps, and UI vocabulary from participant explanations, shuffling responses across conditions. Two trained raters independently score `100%` of responses (`216` explanations at `N = 36`). Inter-rater reliability is quantified via **quadratic-weighted Cohen's $\kappa$** and **Krippendorff's $\alpha$** (pre-registered quality bar: $\kappa_w \ge 0.80$). Any discrepancy of `1` point or more is adjudicated by a third masked senior rater; exact tie-break logs are archived with the replication package.

### 6.3 Secondary Process, Workload, and Mediation Measures

- **NASA-TLX (Raw 0 to 100):** Mean of six 21-point subscales (Mental Demand, Physical Demand, Temporal Demand, Performance, Effort, Frustration) after each interface block.
- **System Usability Scale (SUS, 0 to 100):** Standard 10-item usability score after each interface block.
- **Spatial Coordinate Correspondence Scale (3 items, 1 to 7 Likert):** Directly measures Section 3's theoretical mediator:
  1. *"I maintained a consistent mental map of which agent or district I was inspecting when switching between communication, policies, and trade."*
  2. *"Linking an individual agent's rules or messages to city-wide economic outcomes required low mental effort."*
  3. *"I could tell what evidence was directly recorded versus aggregated without confusion."*
- **Client-Side Interaction Telemetry:** Non-invasive event log capturing time-to-first-relevant-evidence, lens/tab transitions, search queries, timeline scrubs, and curtain toggles (used strictly for exploratory behavioral process analysis).

---

## 7. Pre-Registered Hypotheses and Statistical Analysis Plan

### 7.1 Confirmatory and Exploratory Hypotheses

- **`H1` (Diagnostic Accuracy):** Condition C (`Open Eridu`) achieves significantly higher composite `Acc` than Condition A (Raw Logs) and Condition B (Multi-Chart Dashboard).
- **`H2` (Time-to-Discovery):** Condition C achieves a significantly higher correct-discovery hazard rate (`Cox HR > 1.0`) and lower `log(TTD)` than both Condition A and Condition B.
- **`H3` (Mechanism Understanding):** Condition C achieves significantly higher blinded ordinal `MechScore` (`0 to 4`) than both Condition A and Condition B.
- **`H4` (Confidence Calibration):** Condition C yields a significantly lower `Brier Score` (improved calibration and reduced overconfidence bias) than Condition A and Condition B, with strongest separation on blinded Act-I prognosis (`T5`, `T6`).
- **`H5` (Cognitive Load and Spatial Correspondence Mediation):** Condition C reduces NASA-TLX workload relative to Conditions A and B, and within-participant gains in the 3-item Spatial Coordinate Correspondence score significantly mediate the `C vs B` gain in `Acc` and `MechScore`.
- **`H6` (Task-Family Moderation, Exploratory):** The performance advantage of Condition C over Condition B is largest on multi-layer structural synthesis (`T3`) and multi-entity coordination forensics (`T1`, `T2`), and smallest on single-table numeric lookup sub-items.

### 7.2 Statistical Models and Multiplicity Control

1. **Primary Confirmatory Family (`4` Pre-Registered Contrasts):** To maintain strict Type I error discipline while avoiding underpowered over-fragmentation, the primary confirmatory family consists of the `2` primary comparative contrasts (**`C vs B`** and **`C vs A`**) evaluated on the `2` primary diagnostic performance endpoints (**Composite Accuracy `Acc`** and **Censored Time-to-Discovery Hazard / `log(TTD)`**), controlled at familywise $\alpha_{\text{FWER}} = 0.05$ via **Holm-Bonferroni** step-down adjustment (Step 1 threshold $\alpha_1 = 0.0125$, two-sided).
2. **Co-Primary / Secondary Confirmatory Family (`4` Contrasts):** **`C vs B`** and **`C vs A`** on **Mechanism-Explanation Quality (`MechScore`)** and **Confidence Calibration (`Brier Score`)**, likewise controlled via Holm-Bonferroni at $\alpha_{\text{FWER}} = 0.05$ ($\alpha_1 = 0.0125$). All `B vs A` contrasts, NASA-TLX, SUS, mediation, and task-family interaction tests are pre-registered as secondary/exploratory with Benjamini-Hochberg FDR reporting.
3. **Mixed-Effects Model Specifications:**
   - **Accuracy (`Acc`), `log(TTD)`, `Brier`, `NASA-TLX`:** Linear Mixed-Effects Model (LMM, REML with Kenward-Roger / Satterthwaite df):
     $$Y_{i,t} = \beta_0 + \beta_{\text{iface}} \text{Interface}_{i,t} + \beta_{\text{period}} \text{Period}_{i,t} + \beta_{\text{task}} \text{Task}_t + u_i + \varepsilon_{i,t}, \quad u_i \sim \mathcal{N}(0, \sigma_u^2)$$
     with maximal random slopes `(1 + Interface | Participant)` attempted first and simplified to `(1 | Participant)` only on singular convergence (Barr et al. parsimonious fallback).
   - **Strict Full-Pass (`I[Acc == 1]`):** Generalized Linear Mixed-Effects Model (binomial logit GLMM).
   - **Time-to-Discovery Survival (`TTD`):** Mixed-effects Cox proportional hazards model (`coxme`) with Gaussian participant frailty and right-censoring for timeouts (`480 s`) and inaccurate verdicts (`Acc < 0.75`).
   - **Ordinal `MechScore` (`0..4`):** Cumulative Link Mixed Model (proportional-odds `CLMM`, `ordinal::clmm`).
   - **Distribution-Free Robustness Check:** Every primary contrast is accompanied by an exact **paired within-subject sign-flip permutation test** (`10,000` permutations on per-participant interface means) and **Wilcoxon signed-rank test**, guaranteeing valid inference regardless of bounded-score skewness.
   - **Period and Carryover Diagnostic:** Fit an explicit `Interface x Period` interaction check; if carryover is detected ($p < 0.10$), report Block-1-only between-subjects estimates alongside full within-subjects estimates as a sensitivity analysis.

---

## 8. Statistical Power Calculation and Sample Size Justification

Because `N` must be a multiple of `18` to preserve exact balance across all 18 Latin-square cells, we computed exact two-sided paired-$t$ power via numerical integration over the exact noncentral-$t$ distribution (verified programmatically in [`validate_task_bank.py`](validate_task_bank.py)) across `N in {18, 24, 36, 48, 54}` participants at both nominal $\alpha = 0.05$ and the strict Holm-Bonferroni Step-1 threshold $\alpha_1 = 0.0125$ (`4` primary confirmatory contrasts). Effect sizes are expressed as paired Cohen's $d_z = \mu_\Delta / \sigma_\Delta$; empirical HCI visual-analytics vs log/dashboard debugging evaluations typically observe $d_z \in [0.55, 0.90]$ for `C vs B` and $d_z > 0.90$ for `C vs A`.

| Evaluable `N` | `df` | 18-Cell Replicates | Total Trials (`6N`) | Power @ $\alpha=0.05$ ($d_z=0.50$) | Power @ $\alpha=0.05$ ($d_z=0.60$) | Power @ $\alpha=0.05$ ($d_z=0.80$) | MDE 80% ($\alpha=0.05$, $d_z$) | Power @ Holm $\alpha_1=0.0125$ ($d_z=0.60$) | Power @ Holm $\alpha_1=0.0125$ ($d_z=0.80$) | MDE 80% (Holm $\alpha_1=0.0125$, $d_z$) | Study Role |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| `18` | `17` | `1` | `108` | `51.6%` | `67.0%` | `89.2%` | `0.70` | `42.7%` | `72.0%` | `0.87` | Underpowered for Holm `C vs B` (pilot / interim only) |
| `24` | `23` | `1.33` | `144` | `65.0%` | `80.4%` | `96.3%` | `0.60` | `59.6%` | `87.5%` | `0.73` | Partial Latin square; acceptable only for large effects |
| **`36`** | **`35`** | **`2`** | **`216`** | **`83.1%`** | **`93.8%`** | **`99.7%`** | **`0.48`** | **`82.6%`** | **`98.1%`** | **`0.58`** | **Primary Confirmatory Target (enroll `42` for ~14% buffer)** |
| `48` | `47` | `2.67` | `288` | `92.4%` | `98.3%` | `>99.9%` | `0.41` | `93.6%` | `99.8%` | `0.50` | Partial replicate; high power |
| **`54`** | **`53`** | **`3`** | **`324`** | **`95.0%`** | **`99.1%`** | **`>99.9%`** | **`0.39`** | **`96.2%`** | **`99.9%`** | **`0.47`** | **Extended Moderation Target (`Task Family x Interface`)** |

**Sample Size Decision:**
- **Primary Confirmatory Target:** **`N = 36` evaluable participants** (`2` complete 18-cell balanced replicates = `216` timed trials, `72` trials per interface, `12` trials per `(Task, Interface)` cell). At `N = 36`, even under strict Step-1 Holm-Bonferroni correction ($\alpha_1 = 0.0125$), the study achieves **`82.6%` power** at medium-to-large $d_z = 0.60$, **`98.1%` power** at $d_z = 0.80$, and `80%` power down to MDE $d_z = 0.58$ (`d_z = 0.48` at nominal $\alpha = 0.05$). To absorb an expected `~14%` dropout, browser-crash, or incomplete-session rate while keeping all 18 cells exactly filled (replacing dropped slots in-cell), we enroll up to **`N = 42` participants**.
- **Optional Extended Scale-Up:** **`N = 54` evaluable participants** (`3` complete 18-cell replicates = `324` trials), pushing Step-1 Holm `80%` MDE down to $d_z = 0.47$ and providing `18` observations per `(Task, Interface)` cell for robust `Task Family x Interface` moderation estimates.

---

## 9. Recruitment, Eligibility, Ethics, and Data Governance

1. **Participant Population and Stratification:** Recruit `N = 36` to `54` adult technical practitioners and researchers (`age >= 18`, fluent in English) with at least 1 year of practical experience inspecting software execution logs, analytics dashboards, or multi-agent/ML workflows. Recruit across two balanced strata mapped evenly across 18-cell replicates: (a) **AI/ML and Agent Researchers** (`50%`) and (b) **Systems, Data, and HCI Engineers** (`50%`).
2. **Strict Exclusion Criteria (Eliminating Prior-Exposure Bias):** Exclude any individual who has previously contributed to, tested, reviewed, or explored the Open Eridu / Project ERiDU codebase, viewer, or experimental corpus.
3. **IRB / Ethical Review Readiness:** The protocol involves benign desktop analytical tasks over synthetic simulation logs with zero deception beyond standard neutral condition blinding (`Alpha/Beta/Gamma`), zero physiological sensors, and zero sensitive personal data, qualifying for minimal-risk exempt or expedited Institutional Review Board (IRB) review. Participants provide written digital informed consent, receive fair hourly compensation (recommended USD 35 to 45 flat honorarium for a 75-minute session, paid regardless of diagnostic accuracy; optional small calibration bonus pool or flat rate per institutional policy), and may withdraw at any time without penalty.
4. **Exclusion and Stopping Rules (Pre-Registered):** Sessions are excluded prior to unblinding ONLY on objective technical/process failures: (a) unrecoverable browser/network crash lasting `> 60 s` during a timed trial, (b) failing to complete at least 2 of 3 interface blocks, or (c) attention/warmup failure where a participant submits empty fields on `>= 3` tasks. No participant is ever excluded based on low accuracy, slow `TTD`, or adverse interface feedback (strict intent-to-treat retention).
5. **Open Science and Data Privacy:** Store all responses under pseudonymized IDs (`P01..P54`) separated from recruitment/payment records. Release the de-identified trial-level dataset, anonymized explanations, dual-rater grading sheets, R/Python analysis scripts, and frozen archive bundles under open scientific licenses (CC-BY-4.0 data, MIT scripts) alongside OSF / AsPredicted pre-registration prior to data collection.

---

## 10. Pilot Protocol and Threats-to-Validity Mitigation

### 10.1 Pre-Launch `N = 6` Think-Aloud Pilot
Prior to enrolling the confirmatory cohort, conduct a **6-participant think-aloud pilot** (covering all `6` interface permutations `A/B/C` once) strictly excluded from confirmatory hypothesis tests. Pilot gates before freezing the protocol:
1. **Timing Calibration:** Verify median `TTD` across `T1..T6` falls in `[120 s, 360 s]` (preventing ceiling timeouts at `480 s` or trivial `< 30 s` floor effects).
2. **Runtime Reliability Verification (Addressing Section 11 Audit):** Confirm `0` component-loading stalls, `0` frozen loaders, and `< 2 s` cold-load latency across all 6 task worlds and all panels (`Policy Web`, `Trade Web`, `Machine Pace`, `Activity`, `Policies`, `Signals`) at `1440 x 900`.
3. **Rubric Calibration:** Dual-grade all `36` pilot explanations to verify $\kappa_w \ge 0.80$ and resolve any ambiguous wording in participant prompts or rating anchors.

### 10.2 Threats to Validity and Engineering Controls

| Validity Threat | Specific Risk | Protocol Control |
| :--- | :--- | :--- |
| **Information Asymmetry (Internal)** | Condition C shows precomputed metrics unavailable in A or B. | All 3 interfaces mount the identical frozen `export/observer/` + `machine_only.json` bundles; feature-parity table (Section 3.2) audited before pilot. |
| **Strawman Baselines (Construct)** | Weak raw text dump for A or bare static images for B inflates C's gain. | Condition A includes fast search, phase/type/seat filters, and syntax-highlighted JSON trees; Condition B includes synchronized day scrubber, sortable KPI tables, and interactive charts. |
| **URL Answer Leakage (Internal)** | Viewer deep-links pre-focus the answer agent or event ID. | Strictly separate blinded `participant_start_url` (`lens=city`, no `follow=`/`beat=`) from post-study `gold_evidence_url`, verified automatically by `validate_task_bank.py`. |
| **Hindsight Bias in Calibration (Construct)** | Participants see Act II curves before stating prognosis confidence on `T5`/`T6`. | Hard two-stage UI lock: Stage A probability confidence is committed and immutable before Stage B unlocks Act II series. |
| **Speed-Accuracy Confounding (Conclusion)** | Fast wrong guesses lower naive mean `TTD`. | Primary time analysis uses right-censored Cox proportional hazards survival modeling treating wrong/timed-out trials as censored. |
| **Experimenter Demand & Grader Bias (Internal)** | Branded naming or unblinded qualitative grading favors Open Eridu. | Neutral `Alpha`/`Beta`/`Gamma` condition labels; stripped and shuffled responses graded by two masked independent raters ($\kappa_w \ge 0.80$). |
| **Act II Visual Misinterpretation (Construct)** | Observer assumes Day-400 3D buildings updated in Act II. | All three interfaces display identical explicit record-scope notices (*"Days 101 to 400 record aggregate daily score only"*); `T5` Level-4 rubric explicitly rewards recognizing this evidence boundary. |
| **Carryover and City Familiarity (Internal)** | Remembering a city from Block 1 helps Block 2. | Six completely distinct civilizations (`6` unique primary runs) + 18-cell permutation-by-cyclic balanced Latin square + explicit `Interface x Period` sensitivity check. |

---

## 11. Verification and Replication Checklist

Before running the pilot or confirmatory cohort, execute the read-only validator against the canonical archive root:

```bash
python experiments/s7_hci_study/validate_task_bank.py
```

The validator confirms `100%` pass across:
1. All `6` primary runs and `2` comparison runs (`run_manifest.json` provenance hashes, seeds, models, `N`),
2. Every single cited event ID (`eid`, `type`, `phase`, `seat`) and Day-100 / Day-95 policy ID directly from `Eridu-e11/runs/`,
3. End-to-end recomputation of `T1` (`d43:e93` + `8` refusals), `T2` (`4` deliveries = `23,392` + `5` refusals + `Agent-5/p147` idle + `d100:e111` `496` timber), `T3` (`4` distinct tie-free Day-17 network hubs), `T4` (`Days 92-95` streak + `746` policy buildings on Day 95 + `189.33x` Act II), `T5` (`73/100` lead + `D117` overtake + `D129` peak + `10` negative days + `p5`/`p7`/`p9` build asymmetry), and `T6` (`0` signals + `153`/`130` refusals + `37` horizon-guarded policies + `D126` stall),
4. Exact 18-cell Latin-square balance, blinded URL hygiene, zero em/en dashes, and exact noncentral-$t$ statistical power verification.
