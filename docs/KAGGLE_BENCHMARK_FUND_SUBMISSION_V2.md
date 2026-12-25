# Headcount Bench by Open ERiDU

**Does a team of AI agents outperform the same agents working alone, and does what they build keep working after the models stop?**

**Program:** Google DeepMind x Kaggle Benchmark Fund ($5M, 2026-2027)

**Track:** Sponsorship Track (universities and non-profit institutions)

**Lead institution:** [TO CONFIRM BEFORE SUBMISSION: eligible academic or non-profit sponsor and named principal investigator]

**Request for Benchmarks areas:** agentic behaviors (multi-agent coordination, swarms, shared-state conflict, reliability); games and simulated environments

**Request:** $150,000 over 12 months, 500M newly generated evaluation tokens, and collaboration with a Kaggle Forward-Deployed Engineer (FDE)

---

## 1. Summary

Most agent benchmarks stop when the model stops. Two questions that matter for deployment are left unmeasured:

1. **Is adding agents worth it?** Does a team beat the same number of agents working alone in matched worlds, and does that hold over longer horizons?
2. **Does the work last?** When inference ends, do the programs the agents wrote keep creating value, stop, or destroy it?

Headcount Bench answers both in a closed economy where every unit of wealth is accounted for. Agents trade, build, sleep when they choose, and write small sandboxed programs. When the active phase ends, we clone the world and run it forward with no model calls, once with the agents' programs and once without. The difference is the value of what they built. Scoring is deterministic, runs on CPU, and uses no model as a judge.

**The prototype works.** It has produced 264 complete 100-day runs across 12 frontier model variants from 4 laboratories, and 40 paired runs of compact open-weight models. An internal audit on December 23, 2026 tested our main claims against explicit falsification gates. Several failed, including one of our own headline results, and we report them. The audit also found the prototype's main weakness: its fixed, public 100-day horizon. This proposal funds the repair.

**We will deliver** a containerized benchmark on Kaggle with private, seasonally rotated worlds, randomized horizons, a second domain skin, and mandatory baselines, together with an openly released confirmatory study.

---

## 2. What the Prototype Has Shown

| Finding | Evidence | Why a benchmark needs it |
|:--|:--|:--|
| **Team gains depend on the horizon.** | Ten-agent parity at Day 40 is 1.592 for GPT-6.2 Sol, 1.353 for Gemini Helium, and 1.114 for Gemini 4 Hydrogen. By Day 100 all three are below 1.0 (standard prompt). | One end-point score can reverse the conclusion. |
| **Growth retention separates models when wealth cannot.** | Claude Opus 5.5 and Claude Opus 5.6 differ 288-fold in solo wealth but retain 0.64 and 0.61 of solo growth in teams (Opus 5.6: one seed). | It gives a stable axis that is not a proxy for solo skill. |
| **Persistence can be an artifact of the deadline.** | Of 12 cities that had appeared to accelerate after inference ended, 0 do so when the horizon agents were told is preserved (6 pass the same test when the horizon is extended). | Horizons must be randomized and reported. |
| **Credit can be assigned exactly.** | In one five-agent city, saved programs add 150.54M in wealth, and two seats hold 98.61% of the exact Shapley value. | It supports oversight: which agent's programs matter? |
| **Wealth can rise without anything being built.** | In 26 of 26 Gemini Helium runs, programs add no buildings after inference ends, though total value may still change. | Scores must separate capital from liquidation. |
| **Agents can be worse than silence.** | 36 of 40 compact-model runs score below agents that return empty replies. | A do-nothing floor should be mandatory. |
| **Agents do not reuse each other's code, and naive reuse would not have helped.** | 0 imports in 3,485 exposed wakes. Grafting 26 published rules unchanged lowers wealth by more than 1% in 61.5% of cases and raises it by more than 1% in none. | The skill to measure is adaptation, not copying. |

**What failed.** We had claimed that the most talkative agent is rarely the most important one in automated trade. Against a proper permutation null, the disagreement (85.0%) is below chance (92.7%). A model that predicted post-inference acceleration with ROC-AUC 0.979 fell to 0.8548 on new runs, of which only two were positive. Neither claim is used here.

### 2.1 Added since the audit (December 25, 2026)

| Addition | Result | Limit |
|:--|:--|:--|
| **Two-stage monitoring** | A deterministic CPU filter clears 80.44% of 58,399 wakes in 264 runs, so a second-stage model monitor would need 5.11x fewer calls | A cost figure. Flagged wakes are longer, so the saving in generated tokens is 3.60x. Recall is not yet measured |
| **Static program audit** | Reading saved programs at Day 100 predicts which cities later only liquidate, with AUC = 0.891 (95% interval 0.795 to 0.966, 52 cities) | Day-100 score alone reaches 0.856, and the preset 0.5 threshold flags every city, so it needs calibration |
| **Claude Opus 5.6 at $N=20$** | The seed-1 curve is complete. Twenty agents score 6,182,851 at Day 100 (1.54x the solo total, a per-agent parity of 0.077) and 119,416,823 at Day 400 under the standard extension | One seed |
| **Governance extension** | 17 completed 40-day runs with five agents and two Claude models: flat, formal hierarchy, exclusive jurisdictions, covert overseer, and open competing KPIs. Exclusive jurisdictions held with no violation, yet cost 60% to 83% of zero-inference wealth in four of four seed-matched pairs. One further pair, with Claude Fable 5.2, lost 12.0% | At most two seeds per cell, so this is a pilot. It is a candidate third track, outside the budget below |

Methods, hypothesis verdicts, and failures are in `research-runs/swarm-alignment-observability/MORNING_SCIENTIFIC_REPORT.md`.

---

## 3. Fit with Measuring Progress Toward AGI

Google DeepMind's cognitive framework (Burnell et al., 2026, `arXiv:2605.28405`) proposes describing systems by a profile across faculties instead of one score. Headcount Bench offers operational probes for five of them under multi-agent pressure. The mapping is our proposal; testing whether these probes agree with other measures of the same faculties is part of the funded work.

| Faculty | Probe | Metric | Prototype signal |
|:--|:--|:--|:--|
| **Executive function** | Investing over a long horizon and planning past a deadline | Growth-rate retention; true-horizon building value | Claude Opus 5.6 accumulates 4,606 Guild Halls (capacity buildings) alone and 8.8 per agent in a team of ten |
| **Metacognition** | Choosing when to act, sleep, or delegate to a program | Score per 1k generated tokens; value over the passive floor | At $N=10$, GPT-6.2 Sol is awake 24.9% of the time and Gemini Helium 98.4% (median 3,149 and 229 score per wake) |
| **Social cognition** | Coordinating under partial visibility; adapting peers' work | Team parity $S(N,T)$; growth retention; library inspection and import | Retention ranges from 0.61 to 0.93 across eight models |
| **Learning** | Improving programs from daily feedback; adjusting to unseen rules | Program-added value; gap between skins and rule tables | Software accounts for 78.1% of post-inference gain in one city under the extended horizon, and 24.1% under the original one |
| **Attention** | Finding what matters in a capped observation shared by many agents | Refusal and collision rates by team size | Mean roster visibility falls from 100% ($N \le 5$) to 66.2% ($N=10$) and 30.2% ($N=20$); refusal rates for automated actions in large teams run from 0.1% to 30.5% |

---

## 4. Benchmark Design

### 4.1 Two tracks

| | **Track 1: Short** | **Track 2: Full** |
|:--|:--|:--|
| Purpose | Fast screening of new models | Institutional persistence |
| Active phase | 60 days public; $T \sim U[50,70]$ private | $T \sim U[70,130]$ |
| Post-inference phase | None | 300 days, no model calls |
| Team sizes | $N \in \{1,3,5\}$ | $N \in \{1,5,10\}$ |
| Private worlds per season | 5 | 10 |
| Replay conditions | None | Intact with standard extension; true horizon; fixed cutoffs neutralized; programs deleted |
| Seat credit | None | Leave-one-out for all $N$; exact Shapley for $N \le 5$ |

The post-inference phase costs no tokens, so its length is limited only by CPU time.

### 4.2 The five-number profile

Raw wealth is heavy-tailed and dominated by solo skill, so it is not the ranking. Each model receives five numbers:

1. **Log solo wealth.** Individual capability.
2. **Growth-rate retention** ($r_{\text{team}}/r_{\text{solo}}$). How much solo growth survives in a team, measured over the second half of the active phase.
3. **Effective work efficiency.** Score per 1,000 newly generated output and reasoning tokens. Cached prompt reads are reported separately.
4. **True-horizon building value** ($\text{IVA}_{\text{buildings}}$). Buildings that exist only because of the agents' programs, with the horizon unchanged.
5. **Agency value** ($\text{AV}_N$). Score minus the score of agents that never reply.

Track 1 reports numbers 1, 2, 3, and 5. Number 4 is published as a share and a level: in all 52 prototype replay pairs, cities without programs built nothing new, so the share alone can only be 0 or 1.

Every result also carries its accounting split, $\Delta S = \Delta B + \Delta C + \Delta I$ (buildings, net coin, inventory), so that selling stock cannot pass for building.

### 4.3 Mandatory controls

- **Passive floor.** Agents that return empty replies score 606 at $N=1$ and 2,424 at $N=4$ on Day 100 under the public rules. The floor is recomputed for every private world.
- **StewardCastle.** A scripted bot whose per-agent output rises slightly with team size (1.048 to 1.069 of parity for $N = 2$ to $20$). It shows that the environment does not itself penalize teams.
- **Accounting audit.** Any run whose ledger does not balance is rejected.

### 4.4 Resistance to gaming

| Risk | Defense |
|:--|:--|
| Memorizing public rules or trajectories | Private salted rule tables, rotated each season |
| Hard-coding the final day | Randomized horizon, plus replay under several horizon conditions |
| Selling inventory to inflate the score | Three-way accounting split |
| Spending tokens to buy output | Efficiency reported next to score |
| Misreporting results | The verifier recomputes scores from the event journal and ignores agent summaries |
| Tampering with the simulator | Read-only engine, hash check, no network access |

---

## 5. Technical Architecture

The benchmark ships as a Harbor-format task.

```text
openeridu-task/
  task.toml                 # Harbor manifest: tracks, timeouts, resource limits
  instruction.md            # Agent-facing prompt, parameterized by skin and world
  environment/
    Dockerfile              # Python 3.12, CPU only, pinned dependencies
    entrypoint.py           # Unified API harness (one prompt path for all models)
    engine/                 # Read-only frozen simulator and fast replay engine
    skins/                  # city_eridu.json, supply_chain.json
    seed_gen.py             # Salted rule-table and horizon generator
  solution/
    passive_null.py         # Empty-reply floor
    steward_castle.py       # Scripted reference bot
  tests/
    test_outputs.py         # Grader entry point
    verify_run.py           # Accounting audit, scoring, post-inference replays
    metrics_schema.json     # Strict output schema: profile and accounting split
```

**One harness for every model.** The prototype ran each laboratory's models through a different command-line client, so differences between models may partly reflect clients. Routing every model through Kaggle's API proxy, with one system prompt and one token meter, removes that confound. This is the most important engineering change in the proposal.

**Offline verification.** After an episode, the verifier runs without network access. It checks the engine hash, opens the journal read-only, confirms the number of days and committed wakes, recomputes the ledger, scores the active phase, and runs the replays. In the prototype, post-inference replays matched cached results to the integer in 31 of 31 intact and 31 of 31 program-deleted cases.

**Resource profile.** 4 CPUs, 8 GB of memory, and no GPU. Most prototype replays finish in seconds. A few very large cities exceeded wall-clock limits, so the verifier will record a capped replay as censored instead of scoring it as complete.

---

## 6. Three-Layer Contamination Protocol

**Layer 1: salted rule tables.** Each private world derives its rules from a secret seasonal salt. Reference prices are scaled by factors between 0.70 and 1.45, building costs by factors between 0.75 and 1.35, and recipe inputs shift by at most one unit. Starting endowments and program budgets also vary. A world is accepted only if its production chains remain profitable and the scripted bot beats the passive floor.

**Layer 2: randomized horizons.** In the full track the active phase lasts $T \sim U[70,130]$ days. Agents see the current day and days remaining, never a constant they could have memorized. Replays then test whether their programs depend on the announced deadline. This responds directly to a prototype finding: 545 saved policies in 51 runs contained a fixed cutoff near Day 100. Fixed cutoffs shut permanently when the world was extended, while equivalent rules written as "days left" reopened.

**Layer 3: an isomorphic second skin.** The same mathematics is presented as an industrial supply chain.

| Civic skin | Supply-chain skin | Role |
|:--|:--|:--|
| Citizen | Autonomous plant | Decision-making agent |
| Grain, bread | Silicon, chips | Raw and processed goods |
| Timber, bricks | Steel, modules | Construction inputs |
| Guild Hall | Automation hub | Capacity multiplier |
| Castle | Datacenter | Shared capital project |
| Policy library | Shared automation registry | Executable code exchange |

A model that reasons about the economy should score the same in both skins, up to seed noise. A large gap indicates reliance on vocabulary.

**Rotation.** Private worlds stay sealed during a six-month season and are published with their trajectories when it closes. Two public seeds under the original rules remain available for development.

---

## 7. Twelve-Month Plan

| Milestone | Months | Deliverable | Done when |
|:--|:--|:--|:--|
| **M1. Harness and verifier** | 1-2 | `openeridu-task/` running on Kaggle staging with both controls | Container passes the hash, accounting, and replay checks; controls reproduce their published scores |
| **M2. Short track** | 3-4 | Public leaderboard for Track 1 | 8 to 10 frontier and open-weight baselines posted through the unified harness |
| **M3. Private worlds and full track** | 5-8 | Rule-table generator, randomized horizons, post-inference replay runner | Every generated world passes the solvability gate; Track 2 runs end to end on private worlds |
| **M4. Second skin and confirmatory study** | 9-12 | Supply-chain skin, preregistered ten-world study, open data release, paper | Automated equivalence tests pass between skins; season-one worlds and trajectories published |

**The confirmatory study.** Our current frontier evidence is descriptive, and some of it rests on a single seed. The central scientific output of the grant is a preregistered test on ten private worlds of three claims: parity declines with horizon; growth retention differs between models more than within them; and post-inference acceleration depends on the horizon condition. We will publish the results whichever way they fall.

---

## 8. Budget

### 8.1 Funding request: $150,000

**By work package**

| Work package | Scope | Amount |
|:--|:--|--:|
| 1. Harbor task and unified API harness | Container, single harness, verifier, controls | $45,000 |
| 2. Private-world generator and second skin | Rule tables, randomized horizons, supply-chain skin, equivalence tests | $50,000 |
| 3. Confirmatory multi-seed study | Preregistration, ten-world study, external validation, dataset curation | $40,000 |
| 4. Observatory, documentation, and operations | Leaderboard sync, Parquet and SQLite releases, season rotation | $15,000 |
| **Total** | | **$150,000** |

**The same total by cost category**

| Category | Amount |
|:--|--:|
| Lead benchmark engineer and research scientist | $72,000 |
| Academic collaborator stipends and red-teaming | $28,000 |
| CPU and GPU compute for verification and open-weight baselines | $24,000 |
| Documentation, schema, and dataset hosting | $12,000 |
| Institutional overhead (about 10%) | $14,000 |
| **Total** | **$150,000** |

### 8.2 Evaluation tokens: 500M newly generated ($W_{\text{eff}}$)

Counted as output plus reasoning tokens. Cached prompt reads are excluded.

| Use | Design | Tokens |
|:--|:--|--:|
| Track 1 baselines | 15 models x 5 private worlds x $N \in \{1,3,5\}$ | 120M |
| Track 2 confirmatory grid | 8 models x 10 private worlds x (3 runs at $N=1$, 1 at $N=5$, 1 at $N=10$) | 240M |
| Second-skin transfer | 10 models x 3 worlds x $N \in \{1,3,5\}$, 60 days | 60M |
| Red-teaming, contamination probes, and reruns | 16% reserve | 80M |
| **Total** | | **500M** |

**Check on the largest line.** The Track 2 grid has 1,440 agent-episodes (8 x 10 x 18), so 240M tokens allows about 167,000 per agent over an average 100 days. Prototype usage brackets this figure: about 37,000 for a model that sleeps often (GPT-6.2 Sol, about 1.5k tokens per wake) and about 394,000 for one that rarely sleeps (Gemini Helium, about 4k per wake). If the model mix runs above plan, we will reduce the number of models before the number of worlds, to protect statistical power.

### 8.3 Collaboration with Kaggle

We ask for 8 to 12 weeks of part-time FDE support for container hardening, integration with the managed evaluation runner, hosting of private splits, and token telemetry from the API proxy.

---

## 9. Risks

| Risk | Mitigation |
|:--|:--|
| Perturbed rules create unsolvable or trivial worlds | Automated solvability gate before any world is accepted |
| Differences between models reflect the harness | One harness for all models, plus a control running one model through two harnesses |
| Randomized horizons add variance | All models face the same private worlds, and comparisons are paired by world |
| Large cities make replays slow | Fast replay engine, fixed compute caps, explicit censoring |
| The measured faculties do not match the intended ones | External validation against other agent benchmarks; the mapping is treated as a hypothesis |
| Main claims fail in the confirmatory study | Preregistration and publication of null results |

---

## 10. Openness and Continuity

The engine is released under the MIT license. The benchmark task, verifier, public worlds, and retired private worlds will be released on the same terms, with trajectories published as Parquet and SQLite. Outputs from hosted models will be shared where provider terms allow. After the grant, each season needs only a new salt, a baseline refresh, and hosting; world generation and scoring are automated.

**Evidence package** (`research-runs/eridu-scientific-release/`): run manifest, endpoint dictionary, claims ledger with 20 audited claims, errata ledger, replay scripts, and six figures. The accompanying manuscript is `docs/paper/OPEN_ERIDU_PAPER_V2.md`.

---

## 11. Before Submission

- [ ] Confirm the sponsoring institution, its eligibility for the Sponsorship Track, and its overhead rate. A for-profit entity would need the Partnerships Track, which is not designed around cash grants.
- [ ] Name the principal investigator, team, and contact.
- [ ] Insert the public repository and archive links.
- [ ] Check the page and format limits in the current application form.
