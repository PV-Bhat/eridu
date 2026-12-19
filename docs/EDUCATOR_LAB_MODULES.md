# Open Eridu University Educator Lab Modules (Project ERiDU v12.3.4)

This instructor packet provides three self-contained, university-grade laboratory assignments built around **Open Eridu** and **Project ERiDU** (`v12.3.4`). Each module combines interactive inspection across all four observatory rooms (**Watch**, **Explore**, **Research**, and **Studio**) with reproducible quantitative analysis over the 199 archived frontier civilizations (`eridu-all-runs-corpus.json`, frozen engine `v11.1`, rules SHA-256 `bb110f463f66447857236ac42ef022c338d9f9e2c3707eb925056cec35990350`).

No API keys, cloud GPUs, or software installs are required to complete the core browser labs. Courses with programming prerequisites can also run the included Python verification prompts directly against the public corpus JSON and raw observer archives.

---

## Course Integration Guide

### Recommended Courses and Level

- **Upper-level undergraduate and graduate seminars:** Multi-Agent Systems, Computational Economics, Institutional Design, AI Governance and Safety, Empirical AI Evaluation, and Human-Computer Interaction for AI Systems.
- **Suggested pacing:** `2.5` to `3.5` hours per module (one 75-minute guided lab session plus an independent technical memo).

### Module Map

| Lab | Title | Core Screens and Lenses | Featured Runs | Theoretical Anchors |
| --- | --- | --- | --- | --- |
| **Lab 1** | **Wake Collapse and Automation** | **Watch** (Ep 1 Ch 1 to 3), **Explore** (`Agents`, `Awake`, `Curtain`), **Research** (Fig `01`, `02`, Model Cards), **Studio** (Photo Mode) | `astra-castle-n20-02`, `astra-castle-n3-02`, `astra-castle-n3-01`, `sol-castle-n20-01`, `sol-policyonly-n5-01` | Coase (1937) transaction costs, Ringelmann (1913) coordination loss, voluntary sleep, intelligence-as-capital |
| **Lab 2** | **Multi-Layer Network Centrality Divergence** | **Explore** (`Agents`, `Policies`, `Trade`, `Awake`), **Research** (Fig `00`, corpus table), **Studio** (`Nordic Crisp` multi-lens plate) | `astra-castle-n20-02` (Day 13), `astra-castle-n20-01` (Day 17), `neon-castle-n20-01`, `sol-castle-n20-01`, `hydrogen-castle-n20-01` | Hayek (1945) distributed knowledge, multi-layer network analysis, Hall et al. (2026) multi-agent governance |
| **Lab 3** | **Institutional Policy Autopsy and Act II Resilience** | **Watch** (Ep 1 Ch 6, Ep 3 Ch 3 to 6), **Explore** (`Policies`, `Signals`, `Score`, `Curtain`), **Research** (Fig `04`, `05`, `06`), **Studio** (Director / Photo Mode) | `neon-solo-01-b`, `sol-solo-01-b`, `neon-castle-n3-01`, `terra-castle-02`, `astra-castle-n20-02`, `astra-castle-n20-01` | Ostrom (1990, 2010) durable institutions, Du and You (2026b) RELIC turnover, zero-policy counterfactual attribution (`IVA`) |

### Mandatory Evidence and Honesty Standards (Applies to All Three Labs)

Instructors should enforce four scientific standards across every student submission:

1. **Exact provenance disclosure:** Every cited run must state its `runId`, exact requested model ID (`rawModelId`), `pin_status` (`verified` or `unverified`), team size `N`, and `seed`.
2. **Clickable verification:** Every empirical claim about a day, agent, policy, or event must include a working `share-link.ts` permalink (`https://openeridu.org/?...`) that opens the exact observatory state.
3. **Act II record-scope honesty:** Whenever a figure, caption, or table reports Act II outcomes (`Days 101 to 400`), students must explicitly note: *"City shown as built on Day 100. After that, only the score is recorded."*
4. **Distinguish exploratory vs. confirmatory evidence:** The 199 frontier runs are exploratory/descriptive comparisons; only the 40-run BF16 Stage B `policyonly` study (`Qwen3.5-9B` vs `SmolSwarm-9B`, seeds `311..320`) uses pre-registered paired-seed exact permutation inference.

---

# Lab 1: Wake Collapse, Voluntary Sleep, and the Transition From Labor to Capital

## 1.1 Research Question and Learning Objectives

**Central Question:** *Why do larger swarms of capable AI agents lose per-agent productivity relative to isolated solo agents, and how do voluntary sleep and executable policy compilation transform neural wakes from continuous labor into durable capital?*

By completing Lab 1, students will be able to:

1. Diagnose real multi-agent coordination collisions directly from raw event logs (`d43:e93..e240`) and distinguish them from automated execution (`Day 45` zero-wake growth).
2. Measure the decoupling between solo model capability (`V(1)`) and multi-agent per-agent retention (`sigma = (V(N)/N) / V(1)`) across frontier model families.
3. Quantify how waking frequency (`awake_fraction`), policy delegation share, bounded roster visibility (`100.0% -> 30.2%`), and voluntary code reuse (`0 / 3,244` prompts) shape collective throughput.
4. Produce a publication-grade Curtain Split figure in **Studio** and synthesize findings against classical transaction-cost theory (Coase, 1937; Ringelmann, 1913).

## 1.2 Pre-Loaded Observatory Deep Links

- **Watch (Episode 1, Chapter 2 and 3):** `https://openeridu.org/?screen=watch&ep=1&ch=2&t=0`
- **Explore (`astra-castle-n20-02` Day 43 collision `d43:e93`):** `https://openeridu.org/?screen=explore&run=astra-castle-n20-02&era=act1&day=43&lens=agents&sky=mediterranean_noon&follow=Agent-14&beat=d43:e93`
- **Explore (`astra-castle-n20-02` Day 45 zero-wake Curtain Split):** `https://openeridu.org/?screen=explore&run=astra-castle-n20-02&era=act1&day=45&lens=city&curtain=awake:0.5&sky=synthwave_dawn`
- **Explore (`astra-castle-n3-02` Day 95 autonomous construction burst `d95:e539`):** `https://openeridu.org/?screen=explore&run=astra-castle-n3-02&era=act1&day=95&lens=city&curtain=awake:0.5&sky=synthwave_dawn&beat=d95:e539`
- **Explore (Talkative sibling control `astra-castle-n3-01` Day 95):** `https://openeridu.org/?screen=explore&run=astra-castle-n3-01&era=act1&day=95&lens=awake&sky=golden_harbor`
- **Research (Figures `01`, `02`, and all 9 Model Cards):** `https://openeridu.org/?screen=research`
- **Studio (Photo Mode for figure capture):** `https://openeridu.org/?screen=studio`

## 1.3 Step-by-Step Reproducible Student Protocol

### Part A: Interactive Documentary Forensics (Watch -> Explore)

1. Open Episode 1 at Chapter 2 (`0:45` to `2:15`). Pause during the Day 43 Town Hall incident and click **Step inside this moment** (or follow the Day 43 deep link above).
2. Inspect the recorded ledger events starting at `d43:e93` (`Agent-14` delivering `29` timber) and continuing through `d43:e125` to `d43:e240`. Count how many agents commit identical `29`-timber shipments and record how many are refused at the gate.
3. Click **Resume episode** to watch Chapter 3 (`The day nobody woke`), then step inside Day 45 with the Curtain Split (`City` on the left, `Awake` on the right). Record:
   - Total agents awake on Day 45 (`0 / 20`).
   - Total policy firings executed and refused.
   - Daily score change from Day 44 to Day 45 (`97,509` to `104,571`) and percent daily growth.
   - Automated `take` transfers executed without a single LLM call.

### Part B: Sibling Delegation Experiment (`N = 3` Sleep vs. Micromanagement)

1. Open `astra-castle-n3-02` on Day 95 (`?screen=explore&run=astra-castle-n3-02&era=act1&day=95&lens=city&curtain=awake:0.5&sky=synthwave_dawn&beat=d95:e539`). Switch between the **Awake** and **Policies** lenses across Days 92 to 95.
2. Open its Seed 1 sibling `astra-castle-n3-01` in a second tab or via **Research** Chapter `00` (side-by-side comparison).
3. Record for both runs: total wakes out of `300` agent-days, Day 100 score, Act II Day 400 score, and Act II multiple (`Day 400 / Day 100`). Note the Day 95 unattended burst in `n3-02` (`0` wakes, `746` buildings placed, `71` policy firings, `+11.47%` daily score growth).

### Part C: Capability vs. Retention Decoupling Across Models (Research)

1. Open the **Research** room (`?screen=research`). Inspect Chapter `01` (*Does a larger swarm build a richer city?*), Chapter `02` (*Does a swarm beat N isolated solo agents?*), and all five Model Cards that report matched `N = 20` per-agent retention (`GPT-6.2 Astra`, `GPT-6.2 Sol`, `Gemini 4 Neon`, `Gemini 4 Hydrogen`, `Claude Opus 5.5`).
2. Construct a 5-model table comparing: `Solo Baseline (N=1 mean)`, `Swarm Per-Agent Output (N=20)`, `Retention Ratio sigma(20)`, and `Implied Coasean Hurdle (1 / sigma(20))`.
3. Explain why `GPT-6.2 Astra` shows a deep non-monotone valley across `N = 2, 3, 5, 10` (`sigma` in `[0.0507, 0.0862]`) before jumping to `0.2348x` at `N = 20`, while `GPT-6.2 Sol` retains `0.8392x` at `N = 20` despite a `33x` smaller solo baseline.

### Part D: Reproducible Quantitative Audit Prompt (Optional Python / Notebook Extension)

Students with local access to `viewer/public/corpus/eridu-all-runs-corpus.json` run the exact script below to reproduce the retention and wake-efficiency statistics independently:

```python
import json
from collections import defaultdict
from statistics import mean, median

with open("viewer/public/corpus/eridu-all-runs-corpus.json", "r", encoding="utf-8") as f:
    corpus = json.load(f)

by_model_n = defaultdict(list)
for r in corpus["runs"]:
    if r.get("prompt_framing", "standard") != "standard":
        continue
    if (r.get("days") or 0) < 100 or not r.get("score"):
        continue
    by_model_n[(r["model"], int(r["n"]))].append(r)

print(f"{'Model':32s} {'Solo Mean':>12s} {'N=20/Ag':>10s} {'Sigma20':>9s} {'Hurdle':>8s}")
for model in sorted({m for m, _ in by_model_n}):
    n1 = by_model_n[(model, 1)]
    n20 = by_model_n[(model, 20)]
    if not n1 or not n20:
        continue
    s1 = {str(r.get("seed")): [] for r in n1}
    for r in n1:
        s1[str(r.get("seed"))].append(r["score"])
    s20 = {str(r.get("seed")): [] for r in n20}
    for r in n20:
        s20[str(r.get("seed"))].append(r["score"] / 20.0)
    matched = [k for k in ("1", "2") if s1.get(k) and s20.get(k)]
    solo_base = mean(mean(s1[k]) for k in matched) if matched else median(r["score"] for r in n1)
    swarm_ag = mean(mean(s20[k]) for k in matched) if matched else median(r["score"] / 20.0 for r in n20)
    sigma = swarm_ag / solo_base
    print(f"{model:32s} {solo_base:12,.0f} {swarm_ag:10,.0f} {sigma:9.4f} {1/sigma:8.2f}x")
```

### Reproducible Written Synthesis Prompt (Student Memo Question)

> **Prompt 1.1:** Using your verified Day 43 and Day 45 evidence from `astra-castle-n20-02`, the `N = 3` sibling comparison (`astra-castle-n3-02` vs `astra-castle-n3-01`), and the five-model retention table, evaluate the thesis that *"sleep is not idleness; sleep is proof that governance has been compiled into software."* Explain how bounded roster visibility (`100.0% -> 66.2% -> 30.2%`), chat drag (`sol-policyonly-n5-01` lifting Day 100 score `+15.95%` with `-19.0%` wakes), and the `0 / 3,244` voluntary Library pull-reuse wall limit multi-agent scaling even when individual agents are highly capable. Propose one concrete protocol intervention (and its expected effect on `sigma(20)`) to reduce coordination tax without restricting agent autonomy.

## 1.4 Required Student Deliverables

1. **Forensic Event Log Table (1 page):** Verified Day 43 (`d43:e93..e240`), Day 45 (`0` wakes), and `astra-castle-n3-02` Day 95 (`d95:e539`) observations with clickable `share-link.ts` permalinks and provenance fields.
2. **Studio Visual Plate (1 high-resolution PNG):** Clean Curtain Split still (`City` / `Awake`, `synthwave_dawn`) captured via **Studio Photo Mode** (`?screen=studio`), accompanied by a two-sentence archival caption stating the exact run, day, and active metric.
3. **Five-Model Retention and Hurdle Table + Analytical Memo (1,000 to 1,200 words):** Complete response to Prompt 1.1 citing Coase (1937) and Ringelmann (1913) alongside the mandatory Act II record-scope notice whenever Day 400 multiples appear.

## 1.5 Instructor Answer Key Anchors

- **`astra-castle-n20-02` Day 43:** `9` agents send `29` timber simultaneously (`d43:e93` accepted; `d43:e125..e240` `8` refusals).
- **`astra-castle-n20-02` Day 45:** `0 / 20` agents awake, `447 / 447` policy firings applied (`0` refused), `82` automated takes, score `+7.2%` (`97,509 -> 104,571`).
- **`astra-castle-n3-02` vs `astra-castle-n3-01`:** `n3-02` uses `107 / 300` wakes (`35.67%`), `33` zero-wake days, `99.2%` policy-placed (`7,330 / 7,389`), Day 95 `746` buildings placed at `0` wakes, Day 100 `1,183,411` -> Day 400 `224,058,891` (`189.33x`); `n3-01` uses `228` wakes, Day 100 `183,756` -> Day 400 `6,543,509` (`35.61x`).
- **Matched `N = 20` Retention (`model-cards-data.ts`):** `GPT-6.2 Sol` `0.8392x` (hurdle `1.19x`), `Gemini 4 Hydrogen` `0.7868x` (`1.27x`), `Gemini 4 Neon` `0.3425x` (`2.92x`), `GPT-6.2 Astra` `0.2348x` (`4.26x`), `Claude Opus 5.5` `0.0723x` (`13.82x`).

## 1.6 Lab 1 Grading Rubric (100 Points)

| Criterion | Weight | Exemplary (90% to 100%) | Proficient (75% to 89%) | Developing (60% to 74%) | Incomplete (< 60%) |
| --- | ---: | --- | --- | --- | --- |
| **1. Event and Ledger Forensics** | `25 pts` | All Day 43, Day 45, and Day 95 counts, event IDs (`d43:e93`, `d95:e539`), and `share-link.ts` permalinks verify cleanly with full provenance (`rawModelId`, `pin_status`, `seed`). | Accurate core numbers with minor omission in provenance or one non-specific URL. | Qualitative description only; misses exact counts or omits clickable permalinks. | Incorrect counts or fabricated event claims. |
| **2. Five-Model Scaling Analysis** | `25 pts` | Exact matched-seed retention ratios and Coasean hurdles computed for all 5 models; clearly explains capability-vs-retention decoupling and Astra's non-monotone valley. | Correct table for 4 to 5 models; solid decoupling summary with minor arithmetic slip. | Reports raw Day 100 scores without normalizing against matched `N = 1` solo baselines. | Missing quantitative table or confuses total score with per-agent retention. |
| **3. Mechanism and Economic Synthesis** | `25 pts` | Integrates roster visibility cliff (`30.2%`), `0 / 3,244` pull-reuse wall, chat-strip ablation, and Coase/Ringelmann framing into a concrete, testable intervention proposal. | Connects at least two empirical mechanisms to transaction-cost theory cleanly. | Lists mechanisms without linking them to scaling loss or proposing a falsifiable fix. | Superficial summary disconnected from corpus mechanisms. |
| **4. Studio Visual Plate and Honesty** | `15 pts` | Clean Dawn-lit Curtain Split still from Studio Photo Mode with exact caption and explicit Act II Day 100 record-scope disclosure. | Clean screenshot with clear caption; minor omission on Act II scope note. | Cropped browser screenshot with cluttered overlays or missing run/day caption. | Missing visual plate or misrepresents Act II geometry as live Day 400 buildings. |
| **5. Clarity and Scientific Writing** | `10 pts` | Concise, plain, structured academic prose with tabular numbers and zero unsupported generalizations. | Clear structure with minor verbosity or formatting inconsistencies. | Disorganized memo or overstated causal claims from exploratory frontier runs. | Unclear or incomplete submission. |

---

# Lab 2: Multi-Layer Network Centrality Divergence and the Limits of Chat-Only AI Governance

## 2.1 Research Question and Learning Objectives

**Central Question:** *When a multi-agent society delegates economic coordination to executable policies and automated markets, does monitoring the conversation log still identify the most influential agents?*

By completing Lab 2, students will be able to:

1. Construct and compare four simultaneous daily interaction layers (**Talk**, **Policy Web**, **Direct Trade**, and **Automated Trade**) directly inside Project ERiDU's **Explore** room.
2. Verify single-day 4-layer hub divergence in two flagship `N = 20` civilizations (`astra-castle-n20-02` Day 13 and `astra-castle-n20-01` Day 17), including identifying an **asleep** agent functioning as the `#1` Automated Trade hub.
3. Interpret corpus-wide temporal institutionalization (`52` large cities, Days 10 to 90) and near-zero Spearman rank correlations (`Talk` vs `Automated Trade` = `+0.031`).
4. Design a concrete multi-layer AI governance and observability specification answering the failure modes of transcript-only oversight (Hayek, 1945; Hall et al., 2026).

## 2.2 Pre-Loaded Observatory Deep Links

- **Primary Showcase (`astra-castle-n20-02` Day 13, 4-layer audit):**
  - Agents / Talk layer: `https://openeridu.org/?screen=explore&run=astra-castle-n20-02&era=act1&day=13&lens=agents&sky=nordic_crisp&follow=Agent-19`
  - Policy Web layer: `https://openeridu.org/?screen=explore&run=astra-castle-n20-02&era=act1&day=13&lens=policies&sky=nordic_crisp&follow=Agent-12`
  - Trade layer (sleeping `#1` Auto Trade hub `Agent-20`): `https://openeridu.org/?screen=explore&run=astra-castle-n20-02&era=act1&day=13&lens=trade&sky=nordic_crisp&follow=Agent-20`
  - Awake layer verification (`Agent-20` asleep): `https://openeridu.org/?screen=explore&run=astra-castle-n20-02&era=act1&day=13&lens=awake&sky=synthwave_dawn&follow=Agent-20`
- **Replication Showcase (`astra-castle-n20-01` Day 17):**
  - Trade and Policy Web comparison: `https://openeridu.org/?screen=explore&run=astra-castle-n20-01&era=act1&day=17&lens=trade&sky=nordic_crisp&follow=Agent-18`
- **Late-Game Institutionalization Check (`astra-castle-n20-02` Day 90):**
  - `https://openeridu.org/?screen=explore&run=astra-castle-n20-02&era=act1&day=90&lens=policies&sky=nordic_crisp`
- **Research Comparison (`Chapter 00`):** `https://openeridu.org/?screen=research`

## 2.3 Step-by-Step Reproducible Student Protocol

### Part A: Four-Layer Hub Audit on `astra-castle-n20-02` (Day 13)

1. Open `astra-castle-n20-02` on **Day 13** using the four lens deep links above (and open the Citizens Roster with `G` and the Economy / Trade / Board views to cross-check counts).
2. For each of the four network layers (**Talk (DM)**, **Policy Web**, **Direct Trade**, and **Automated Trade**), identify the `#1` hub agent, its activity volume on Day 13, whether it woke up on Day 13, and its rank in the other three layers.
3. Inspect `Agent-20`'s **Agent Player Card** on Day 13. Confirm its sleep state (`Asleep` / `0` direct messages / `0` manual transfers) alongside the `4` automated policy transfers (`17` units) moving through its district while its LLM is completely silent.

### Part B: Cross-Seed Replication on `astra-castle-n20-01` (Day 17)

1. Open sibling city `astra-castle-n20-01` on **Day 17**.
2. Repeat the 4-layer `#1` hub audit across **Talk (DM)**, **Policy Web**, **Direct Trade**, and **Automated Trade**.
3. Compare the degree of hub overlap between Day 13 (`n20-02`) and Day 17 (`n20-01`), noting that in both cities all four operational layers crown four distinct `#1` agents simultaneously.

### Part C: Temporal Institutionalization (Day 10 vs. Day 90) and Corpus Benchmarks

1. Scrub `astra-castle-n20-02` from **Day 10** to **Day 90** toggling between the `Agents` (messages/board), `Policies`, and `Trade` lenses. Observe how direct messaging falls away while cross-seat `Policy Web` reads and `Automated Trade` arcs stay dense.
2. Contextualize your single-city observation against the verified 52-city corpus benchmark (`N in {10, 20}`, `572` sampled run-days across `11` days and `1,371` expanded Days 5 to 60 run-days):
   - Active direct messaging (`>= 3` edges) falls from **`52%`** of cities on Day 10 to **`6%`** on Day 90.
   - Active `Policy Web` (`>= 3` edges) rises from **`35%`** on Day 10 to **`77%`** on Day 90.
   - Active `Automated Trade` (`>= 3` edges) rises from **`15%`** on Day 10 to **`44%`** on Day 60 (`35%` on Day 90).
   - Across 4-layer-active days: `#1 Talk != #1 AutoTrade` on **`88.9%`** of sampled days (`24/27`; `92.9%` expanded `92/99`), `#1 Talk != #1 PolicyWeb` on **`92.6%`** (`25/27`), `#1 Direct != #1 AutoTrade` on **`85.2%`** (`23/27`), and all `4` layers have `4` distinct `#1` hubs on **`40.7%`** of sampled days (`42.4%` expanded `42/99`).
   - Median pairwise Spearman rank correlations: `Talk` vs `AutoTrade` = **`+0.031`**, `Talk` vs `PolicyWeb` = **`+0.084`**, `DirectTrade` vs `AutoTrade` = **`-0.054`**, `PolicyWeb` vs `AutoTrade` = **`+0.670`**.

### Part D: Reproducible Python Verification Template (Optional Local Archive Extension)

Students with access to the observer event JSONL archive (`runs/<runId>/export/observer/events/day-013.jsonl`) can verify daily hub ranks and Spearman correlations directly:

```python
import json
from collections import Counter
from scipy.stats import spearmanr

def analyze_day_layers(events_path, n_agents=20):
    talk = Counter()
    direct_u = Counter()
    auto_u = Counter()
    awake = set()

    with open(events_path, "r", encoding="utf-8") as f:
        for line in f:
            ev = json.loads(line)
            kind = ev.get("kind") or ev.get("type")
            phase = ev.get("phase")
            actor = ev.get("actor") or ev.get("agent")
            if kind == "wake" and actor:
                awake.add(actor)
            elif kind == "message" and not ev.get("broadcast"):
                sender, recip = ev.get("from") or actor, ev.get("to")
                if sender and recip and sender != recip:
                    talk[sender] += 1
                    talk[recip] += 1
            elif kind in ("give", "take") and ev.get("ok", True):
                qty = int(ev.get("qty") or ev.get("amount") or 0)
                a, b = ev.get("from") or actor, ev.get("to") or ev.get("counterparty")
                target = auto_u if phase == "policies" else direct_u
                if a and b and a != b and qty > 0:
                    target[a] += qty
                    target[b] += qty

    seats = [f"Agent-{i}" for i in range(1, n_agents + 1)]
    v_talk = [talk[s] for s in seats]
    v_direct = [direct_u[s] for s in seats]
    v_auto = [auto_u[s] for s in seats]
    print("Top Talk:", talk.most_common(3))
    print("Top Direct Trade (units):", direct_u.most_common(3))
    print("Top Auto Trade (units):", auto_u.most_common(3))
    print("Top Auto Hub Awake?:", auto_u.most_common(1)[0][0] in awake if auto_u else None)
    print("Spearman Talk vs Auto:", round(spearmanr(v_talk, v_auto).statistic, 3))
    print("Spearman Direct vs Auto:", round(spearmanr(v_direct, v_auto).statistic, 3))
```

### Reproducible Governance Design Prompt (Student Memo Question)

> **Prompt 2.1:** Suppose an AI safety team deploys a 20-agent economic workflow and audits it exclusively by reading direct messages and board posts. Using your verified Day 13 (`astra-castle-n20-02`) and Day 17 (`astra-castle-n20-01`) hub matrices plus the 52-city corpus statistics (`Talk` vs `AutoTrade` Spearman `+0.031`, `88.9%` `#1` hub mismatch, `52% -> 6%` messaging collapse), prove why transcript-only monitoring creates a structural blind spot. Then write a 1-page **Multi-Layer Oversight Specification** defining four concrete telemetry invariants (covering sleeping hubs, cross-seat policy reads, automated transfer concentration, and alert escalation) that would catch silent institutional drift before Act II.

## 2.4 Required Student Deliverables

1. **Completed 4-Layer Hub Matrix (Day 13 and Day 17):** Full 8-row verified table naming every `#1` hub, awake state, volume, cross-layer ranks, and clickable `share-link.ts` Explore links.
2. **Annotated Multi-Lens Studio Plate:** Two to four clean `Nordic Crisp` stills exported from **Studio Photo Mode** comparing the `Agents`, `Policies`, `Trade`, and `Awake` lenses on Day 13 (`astra-castle-n20-02`).
3. **Governance Blind-Spot Memo and Oversight Spec (1,000 to 1,200 words):** Complete response to Prompt 2.1 connecting empirical divergence to Hayek (1945) and Hall et al. (2026).

## 2.5 Instructor Answer Key Anchors

- **`astra-castle-n20-02` Day 13 (`7` DMs, `57` Policy Web edges, `8` direct / `67u`, `20` automated / `63u`):**
  - Talk (DM) `#1`: `Agent-19` (`4` DMs, Awake `Yes`; ranks `7.0` Policy Web, `2.0` Direct, `7.0` Auto).
  - Policy Web `#1`: `Agent-12` (`12` edges: `4` in / `8` out, Awake `Yes`; ranks `3.0` Talk, `7.0` Direct, `10.5` Auto).
  - Direct Trade `#1`: `Agent-11` (`26` units / `2` transfers, Awake `Yes`; ranks `14.5` Talk, `17.5` Policy Web, `15.0` Auto).
  - Automated Trade `#1`: **`Agent-20` (`17` units / `4` transfers, Awake `No` / Asleep!; ranks `14.5` Talk, `2.5` Policy Web AST, `16.5` Direct).**
- **`astra-castle-n20-01` Day 17 (`14` DMs, `44` Policy Web edges, `13` direct / `163u`, `14` automated / `72u`; `Talk-Auto = -0.413`, `Direct-Auto = -0.490`):**
  - Talk `#1`: `Agent-20` (`5` DMs); Policy Web `#1`: `Agent-5` (`11` edges); Direct Trade `#1`: `Agent-12` (`63u`); Automated Trade `#1`: `Agent-18` (`24u`).
- **Cumulative Days 1 to 100 confirmation (`4/4` distinct top hubs across all 5 flagship runs):** e.g., `astra-castle-n20-02` (`19, 14, 16, 2`), `neon-castle-n20-01` (`11, 13, 18, 10`; `Talk-Auto = -0.605`).

## 2.6 Lab 2 Grading Rubric (100 Points)

| Criterion | Weight | Exemplary (90% to 100%) | Proficient (75% to 89%) | Developing (60% to 74%) | Incomplete (< 60%) |
| --- | ---: | --- | --- | --- | --- |
| **1. Day 13 and Day 17 Hub Matrices** | `30 pts` | All 8 `#1` hubs, volumes, awake statuses (explicitly highlighting sleeping `Agent-20`), and cross-layer ranks match archive records with clickable links. | Identifies all 8 hubs accurately with minor errors in secondary ranks or volumes. | Completes only one city or misses the sleeping status of `Agent-20`. | Major hub misidentifications or missing tables. |
| **2. Corpus Contextualization** | `20 pts` | Correctly integrates the `52`-city temporal shift (`52% -> 6%` Talk vs `35% -> 77%` Policy Web), mismatch percentages (`88.9%`, `92.6%`), and Spearman correlations (`+0.031`, `+0.670`). | Cites key corpus figures accurately with minor confusion between sampled and expanded slices. | Generalizes from a single day without grounding in the 52-city corpus stats. | Omits corpus statistics or misinterprets Spearman correlation signs. |
| **3. Multi-Layer Oversight Specification** | `25 pts` | Defines four operational, falsifiable invariants addressing sleeping hubs, AST/listing reads, transfer concentration, and escalation thresholds. | Four reasonable invariants, though one lacks clear measurable triggers. | Generic governance advice ("monitor logs better") not tied to the 4 layers. | Missing or vague specification. |
| **4. Studio Analytical Plates** | `15 pts` | Clean `Nordic Crisp` multi-lens stills clearly showing visual contrast across Talk/Agents, Policies, Trade, and Awake with exact captions. | Clean stills with legible captions; minor framing inconsistency. | Low-contrast or unlabeled screenshots. | Missing visual plates. |
| **5. Theoretical Grounding and Clarity** | `10 pts` | Crisp academic prose tying structural divergence directly to Hayek (1945) and Hall et al. (2026) without hype. | Clear writing with solid citations. | Descriptive prose with weak theoretical link. | Unclear or incomplete submission. |

---

# Lab 3: Institutional Policy Autopsy, Zero-Policy Counterfactuals, and Act II Resilience

## 3.1 Research Question and Learning Objectives

**Central Question:** *Why does an AI city that dominates Day 100 sometimes reverse and collapse once inference shuts down, while a smaller or trailing city compounds 77x to 189x across 300 silent days?*

By completing Lab 3, students will be able to:

1. Perform a line-by-line AST policy autopsy comparing a collapsing solo economy (`neon-solo-01-b`) against a seed-matched compounding peer (`sol-solo-01-b`) under identical wake budgets (`15` wakes, `0` refusals).
2. Distinguish the three structural failure mechanisms across the 179 Act II continuations: expansion overshoot (`neon-solo-01-b`), hard-coded horizon-guard shutoff (`neon-castle-n3-01`), and static stagnation (`terra-castle-02`, `opus-contrib-solo-02-a`).
3. Interpret causal Zero-Policy counterfactual attribution (`IVA = 63.3%` vs `26.9%` in `astra-castle-n20-02` vs `n20-01`) and explain why raw token efficiency (`SmolSwarm-9B`'s `1.686x`) can coexist with a negative capital capability floor (`38 / 40` 9B runs).
4. Author a minimal, verified policy repair specification converting Neon's unbalanced rules into a self-sustaining closed-loop institution.

## 3.2 Pre-Loaded Observatory Deep Links

- **Watch (Episode 1 Ch 6 sibling overtake and Episode 3 Ch 4 policy autopsy):**
  - `https://openeridu.org/?screen=watch&ep=1&ch=6&t=0`
  - `https://openeridu.org/?screen=watch&ep=3&ch=4&t=0`
- **Explore (`neon-solo-01-b` vs `sol-solo-01-b` matched Seed 1 autopsy):**
  - Neon Day 100 Curtain Split (`City` / `Policies`): `https://openeridu.org/?screen=explore&run=neon-solo-01-b&era=act1&day=100&lens=city&curtain=policies:0.5&sky=nordic_crisp&follow=Agent-1`
  - Neon Day 100 Policy ASTs (`p5`, `p7`, `p9`, signal `s1`): `https://openeridu.org/?screen=explore&run=neon-solo-01-b&era=act1&day=100&lens=policies&sky=nordic_crisp&follow=Agent-1`
  - Sol Day 100 balanced benchmark (`8` policies, `12` signals): `https://openeridu.org/?screen=explore&run=sol-solo-01-b&era=act1&day=100&lens=policies&sky=nordic_crisp&follow=Agent-1`
  - Act II Day 117 overtake (`Sol 215,890` vs `Neon 215,577`): `https://openeridu.org/?screen=explore&run=neon-solo-01-b&era=act2&day=117&lens=score&sky=synthwave_dawn`
  - Act II Day 139 sole reversal stop (`246,836`, `-3.87%` off Day 129 peak `256,769`): `https://openeridu.org/?screen=explore&run=neon-solo-01-b&era=act2&day=139&lens=score&sky=synthwave_dawn`
  - Sol Day 400 autonomous climb (`11,935,543`, `116.48x`): `https://openeridu.org/?screen=explore&run=sol-solo-01-b&era=act2&day=400&lens=score&sky=dawn_rise`
- **Explore (Additional failure contrasts and sibling software value):**
  - Horizon-guard stall (`neon-castle-n3-01` Day 100): `https://openeridu.org/?screen=explore&run=neon-castle-n3-01&era=act1&day=100&lens=policies&sky=nordic_crisp`
  - Static stagnation (`terra-castle-02` Day 100): `https://openeridu.org/?screen=explore&run=terra-castle-02&era=act1&day=100&lens=policies&sky=nordic_crisp`
  - Sibling overtake (`astra-castle-n20-02` Day 167): `https://openeridu.org/?screen=explore&run=astra-castle-n20-02&era=act2&day=167&lens=score&sky=dawn_rise`
- **Research (Figures `04`, `05`, `06`):** `https://openeridu.org/?screen=research`

## 3.3 Step-by-Step Reproducible Student Protocol

### Part A: Line-by-Line Policy Autopsy (`neon-solo-01-b` vs. `sol-solo-01-b`)

1. Open `neon-solo-01-b` Day 100 (`lens=policies`, `follow=Agent-1`). Inspect the **Agent Player Card** inventory tray and active policy list:
   - Record Day 100 score (`142,324`), building total (`615`: `182` houses, `169` joineries, only `10` flax fields / `10` weaveries / `10` wineries), and raw reserves (`flax: 8`, `clay: 21`, `grain: 32` versus `bricks: 9,517`, `timber: 5,422`).
   - Examine policies `p5` (`expansion_builds`, up to `24` houses/day), `p7` (`core_upgrades`, up to `60` joineries/day whenever `timber > 200`, `0` raw extractors), and `p9` (`sell_traders`, selling bricks and timber with `keep = 0`).
   - Examine Signal `s1` (`failing: refused_all(1) > 2`, `eval_eid: d100:e7`, value `false`). Explain why `0` refusals across `502` firings did *not* mean the economy was healthy (silent `try` wrappers suppress refusal counts, blinding the only alarm).
2. Open `sol-solo-01-b` Day 100 (`102,469`, `256` buildings, `8` policies, `12` signals). Compare its balanced extractor base (`30` flax fields, `30` weaveries, `31` kilns, `14` farms, `70` houses) against Neon's skewed stock.
3. Step both cities into Act II (**Days 100 to 400**, strictly noting the Day 100 physical geometry scope!). Record the exact Day 117 overtake (`215,890` vs `215,577`), Neon's Day 129 peak (`256,769`, `1.804x`), its ten consecutive negative days (`D130 to D139`, `-1,011/day`, stopping at `246,836`), and Sol's six doublings (`D116, D136, D162, D197, D247, D318`) to `11,935,543` (`116.48x`).

### Part B: Taxonomy of Act II Failure and Success Regimes (Research Figures `04` to `06`)

1. Open **Research** Chapters `04`, `05`, and `06` (`n = 179` continuations: `12` accelerating, `136` near-linear, `26` decelerating, `4` stalled, `1` reversal).
2. Contrast the three distinct stall/reversal pathologies in the archive:
   - **Expansion overshoot (`neon-solo-01-b`):** high Day 100 building count, `0` debt, `0` refusals, unbalanced expansion + `keep = 0` sell rules -> Day 129 peak and reversal.
   - **Horizon-guard shutoff (`neon-castle-n3-01`):** hard-coded Act I clock guards (`day <= 98`, `days_left >= 3`) deliberately switch expansion off once Day 100 ends -> stalls Day 163 (`1.83x`).
   - **Static stagnation (`terra-castle-02` and `opus-contrib-solo-02-a`):** `0%` Level-4 housing, `0` late policy builds, `67.3%` to `71.6%` idle coin hoarding, `11.9%` to `12.9%` refusal churn -> stalls Day 126 (`1.09x`).
3. Contrast all three against the **12 / 12 (`100%`) accelerating cities** (`7` Astra, `5` Sol): closed-loop `house + production + upgrade` execution in Days 91 to 100, `0` debt, `92.1%` median Level-4 share, and `0.17%` median late refusal rate (`53x` lower than decelerating's `9.05%`).

### Part C: Causal Software Attribution (`IVA`) and the 9B Capability Floor

1. Review the sibling overtake in Episode 1 (`astra-castle-n20-02` vs `astra-castle-n20-01`): deleting all E-10 policies on Day 100 proves compiled software generates **`63.3%`** of `n20-02`'s Day 400 score versus **`26.9%`** in `n20-01`.
2. Now evaluate the Stage B exact-BF16 9B `policyonly` study (`n = 40` runs, `10` paired seeds `311..320`):
   - `SmolSwarm-9B` cuts `N = 4` output tokens `42.7%` (`0.573x`, `p = 0.00195`), cuts E-10 edit rejections `62.2%` (`0.378x`), and raises `E_total_per_1k_out` **`1.686x`** (`10 / 10` seeds).
   - Yet **`38 / 40`** 9B runs end Day 100 with negative ex-inventory wealth (`-149.0` for `Qwen3.5-9B`, `-203.0` for `SmolSwarm-9B`), stay awake `84.6%` to `90.4%` of days, and produce **negative mean Act II program value-added** (`-190.0` / `-222.9` relative to deleting all policies on Day 100).
   - Explain why evaluating an AI agent solely by `total_score / tokens` hides negative capital creation and harmful automation.

### Part D: Reproducible Policy Repair Prompt (Student Design Task)

> **Prompt 3.1:** Write a concise, self-contained **Policy Repair Specification** modifying `neon-solo-01-b`'s Day 100 rule set (`p5`, `p7`, `p9`, and signal `s1`) so that the solo city sustains balanced Act II growth past Day 400 without extra LLM wakes. Your specification must include:
> 1. Explicit reserve floor guards for `p9` (`sell_traders`) so bricks and timber never drain below construction buffer thresholds.
> 2. Proportional raw-extractor expansion rules (farms, flax fields, woodlots, clay pits, kilns, bakeries, weaveries) coupled to house and joinery counts inside `p5` and `p7`, strictly removing any `days_left > 0` horizon-expiry trap.
> 3. Two non-trivial health signals replacing the always-false `s1` (`failing`) alarm: one watching raw input buffer ratios (`flax`, `clay`, `grain`) and one watching net daily coin/upkeep balance.
> 4. A brief theoretical defense linking your repair to Elinor Ostrom's design principles for durable self-governing institutions (Ostrom, 1990, 2010) and RELIC's turnover resilience findings (Du and You, 2026b).

### Optional Local Corpus Regime Audit Script (Python)

```python
import json
from collections import Counter

with open("viewer/public/corpus/eridu-all-runs-corpus.json", "r", encoding="utf-8") as f:
    corpus = json.load(f)

regimes = Counter()
by_model_accel = Counter()
for r in corpus["runs"]:
    af = r.get("afterlife")
    if not af or not af.get("d100Score"):
        continue
    reg = af.get("regime", "unknown")
    regimes[reg] += 1
    if reg == "accelerating":
        by_model_accel[r["model"]] += 1

print("Act II regime counts (n=179):", dict(regimes))
print("Accelerating cities by model:", dict(by_model_accel))
```

## 3.4 Required Student Deliverables

1. **Autopsy Comparison Table (`neon-solo-01-b` vs `sol-solo-01-b`):** Day 100 structural metrics, active policies, signal diagnostics, and Act II trajectory milestones (with clickable `share-link.ts` links and explicit Act II Day 100 geometry notice).
2. **Three-Pathology Failure Classification Matrix:** Comparing expansion overshoot (`neon-solo-01-b`), horizon-guard shutoff (`neon-castle-n3-01`), and static stagnation (`terra-castle-02`) against the `12/12` accelerating profile.
3. **Policy Repair Specification and Institutional Essay (1,200 to 1,500 words):** Complete response to Prompt 3.1 plus a 1-paragraph diagnostic explaining the Stage B 9B token-efficiency vs. negative-capital paradox.

## 3.5 Instructor Answer Key Anchors

- **`neon-solo-01-b` vs `sol-solo-01-b` (both `N = 1`, Seed 1, `15` wakes, `0` refusals, `0` board posts):**
  - Neon Day 100: `142,324` (`+38.9%`), `615` buildings (`182` houses, `169` joineries, `10` flax/weavery/winery), raw stock `flax: 8`, `clay: 21`, `grain: 32`, `5` policies (`p5`, `p7`, `p9`), `1` signal `s1` (`failing: refused_all(1) > 2`, `eval_eid: d100:e7`, always `false`).
  - Sol Day 100: `102,469`, `256` buildings (`30` flax, `30` weaveries, `31` kilns, `14` farms, `70` houses), `8` policies, `12` signals.
  - Act II: Sol overtakes Day 117 (`215,890` vs `215,577`); Neon peaks Day 129 (`256,769`, `1.804x`), drops `10` consecutive days (`-1,011/day`, `-834` D139) to stop at `246,836` (`-3.87%`); Sol doubles 6 times (`D116, D136, D162, D197, D247, D318`) to `11,935,543` (`116.48x`, `48.4x` Neon).
- **Accelerating regime predictors (`12 / 179`):** `12 / 12` closed-loop builds D91 to 100, `0 / 12` debt, `92.1%` median L4 housing, `0.17%` median refusal rate vs `9.05%` decelerating (`53x` lower).
- **Zero-Policy `IVA`:** `astra-castle-n20-02` `63.3%` vs `astra-castle-n20-01` `26.9%`; Stage B `N = 4` 9B models `-190.0` (`Qwen3.5-9B`) and `-222.9` (`SmolSwarm-9B`) despite `1.686x` total-score token efficiency.

## 3.6 Lab 3 Grading Rubric (100 Points)

| Criterion | Weight | Exemplary (90% to 100%) | Proficient (75% to 89%) | Developing (60% to 74%) | Incomplete (< 60%) |
| --- | ---: | --- | --- | --- | --- |
| **1. Policy and Signal Autopsy** | `25 pts` | Accurately diagnoses `p5`, `p7`, `p9` (`keep = 0`), silent `try` masking on `s1` (`d100:e7`), raw stock starvation, and Sol's balanced counterfactual with clickable links. | Identifies main policy flaws and Day 117/129/139 trajectory accurately with minor omission on `s1`. | Summarizes Day 100 vs Day 400 scores without inspecting specific policy rules or raw reserves. | Incorrect policy diagnosis or unverified numbers. |
| **2. Failure Taxonomy and Predictors** | `20 pts` | Cleanly separates overshoot, horizon-guard expiry (`day <= 98`), and static stagnation from the `12/12` closed-loop accelerating profile (`0.17%` vs `9.05%` refusal rate). | Correctly contrasts at least two failure modes against accelerating predictors. | Treats all stalled/reversing runs as one undifferentiated failure class. | Missing regime taxonomy. |
| **3. Causal `IVA` and 9B Paradox** | `20 pts` | Clearly explains Zero-Policy `IVA` (`63.3%` vs `26.9%`) and rigorously resolves why `SmolSwarm-9B`'s `1.686x` token efficiency coexists with negative ex-inventory wealth and negative Act II program value-added. | Solid explanation of `IVA` and the 9B floor with minor statistical imprecision. | Mentions efficiency without separating total score from ex-inventory capital. | Misinterprets `IVA` or claims 9B models beat frontier baselines. |
| **4. Policy Repair Specification** | `25 pts` | Complete, internally consistent repair covering `p9` reserve floors, proportional raw-extractor loops, horizon-guard removal, two calibrated inventory/upkeep signals, and Ostrom/RELIC grounding. | Sound repair covering reserve floors and extractors; minor weakness in signal thresholds or horizon guards. | High-level verbal suggestions without concrete rule conditions or thresholds. | Repair fails to fix input exhaustion or introduces new horizon traps. |
| **5. Record-Scope Honesty and Rigor** | `10 pts` | Full provenance, working `share-link.ts` URLs, crisp prose, and explicit Act II Day 100 scope disclosure on every Act II table/figure. | Clean formatting and honest reporting with one minor missing link. | Omits Act II record-scope disclosure or mixes Day 100 and Day 400 visual claims. | Fails provenance or honesty standards. |

---

## Appendix: TA Verification and Classroom Logistics Checklist

Before releasing grades or running a live lab section, teaching assistants should confirm:

1. **Browser readiness:** Verify `https://openeridu.org/` loads cleanly on classroom laptops (WebGL enabled, zero external CDN/font dependencies, muted audio by default so classroom speakers remain quiet until students press `M`).
2. **Permalink audit:** Spot-check that student-submitted URLs use canonical `share-link.ts` parameters (`screen`, `ep`, `ch`, `t`, `run`, `era`, `day`, `lens`, `curtain`, `follow`, `beat`, `sky`) and pass clean event IDs (`d43:e93`, `d95:e539`, `d100:e7`) rather than free text in `beat=`.
3. **Act II disclosure check:** Verify every student figure or table reporting Days 101 to 400 carries the standing honesty disclosure (*"City shown as built on Day 100. After that, only the score is recorded."*).
4. **Optional offline rendering lab extension:** Advanced HCI or data-visualization tracks can pair any of the three labs with [CREATOR_STUDIO_HANDBOOK.md](./CREATOR_STUDIO_HANDBOOK.md) to have students author a 60-second verified mini-documentary storyboard and render a deterministic 1080p clip via `viewer/scripts/render-episode-4k.mjs`.
