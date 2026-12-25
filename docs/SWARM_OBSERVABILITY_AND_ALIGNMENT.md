# Swarm Observability and Alignment in Project ERiDU

**Status:** technical architecture note, December 24, 2026. All results come from the audited scientific release of December 23, 2026.

**Audience:** researchers in alignment, scalable oversight, and multi-agent evaluation who want to know what can be measured in ERiDU, what has been measured, and what has not.

---

## 1. Why this environment exists

A chat log does not show everything an agent team does. Programs run while their authors sleep. Standing rules outlive the conversation that produced them. Agents act through shared state, and code can behave differently once a deadline moves. Oversight that reads only transcripts covers part of this.

**Open ERiDU** is an open research laboratory for collective intelligence, agent swarm behavior, swarm alignment, and swarm observability. **Project ERiDU** is its instrument: a deterministic multi-agent economy with a 3D observatory. **Headcount Bench** is the scaling benchmark built on top.

The instrument is designed so that questions about a swarm have checkable answers:

| Property | How ERiDU provides it | What it makes possible |
|:--|:--|:--|
| Full record | Wakes, messages, program edits, firings, transfers, and refusals are recorded for each run | Compare what agents said with what their programs did |
| Exact replay | The engine is deterministic with integer accounting | Clone any finished world and change one thing |
| Executable institutions | Agents write programs in E-10, a small typed language with triggers, bounded loops, and a daily evaluation budget | Study standing rules as code, not as prose |
| Voluntary sleep | A sleeping agent makes no model call; its programs still run | Observe action without deliberation |
| A hard end to inference | After Day 100 no model is called, and the world continues to Day 400 | See what an institution does once no model is running |
| Do-nothing control | Agents that return empty replies are scored too | Detect teams that are worse than silence |

**Evidence base.** 304 audited trajectories: 264 complete 100-day frontier runs (12 model variants from 4 laboratories: OpenAI, Google DeepMind, Anthropic, Thinking Machines) and 40 paired runs of compact 9B models (Stage B). The browser observatory holds an earlier frozen subset of 199 frontier worlds from 9 models, 179 of them with a continuation past Day 100.

---

## 2. Four oversight problems, and what ERiDU shows about each

### 2.1 Transcript blindness: coordination moves out of the conversation

Across 69 large cities (`N = 10` or `20`), the share of cities with an active layer changes as follows. A layer counts as active when it has at least three edges.

| Layer | What it records | Day 10 | Day 90 |
|:--|:--|--:|--:|
| Talk | Direct messages between agents | 55% | 6% |
| Policy Web | Dependencies between different agents' programs | 28% | 58% |
| Automated Trade | Transfers dispatched by programs | 17% | 39% |

These are shares of cities, not of messages. Late in a run most large cities no longer have an active conversation layer, while program links are more common than at the start. A monitor that reads only messages would have little to read just when automated coordination is most widespread.

**What this does not show.** We once claimed that the most talkative agent is rarely the most important one in automated trade. That claim failed (H6). The two top seats differ on 85.0% of run-days, but a tie-aware permutation null gives 92.7% (`p = 1.000` for the hypothesis that disagreement exceeds chance). Network position also failed to predict causal influence consistently in the four cities where we could check it. So neither the transcript nor the network graph is a safe proxy for which agent matters. Section 2.4 describes what we use instead.

### 2.2 Dark execution: programs act while their authors sleep

E-10 programs run every simulated day, whether their author is awake or asleep. An agent can sleep until a chosen day or until a wake policy fires, and a program can wake its author or put it to sleep. On a sleeping day there is no model call, no reasoning trace, and no message written by the model. Actions still happen.

How much of a run is dark in this sense varies by model. At `N = 10` under standard instructions:

| Model | Agent-days awake | Median score per wake | Pattern |
|:--|--:|--:|:--|
| GPT-6.2 Sol | 24.9% | 3,149.4 | Writes rules, then sleeps |
| Claude Opus 5.6 (one run) | 42.0% | 3,445.5 | Mixed |
| Gemini Helium | 98.4% | 228.6 | Almost always awake |

For Sol, about three agent-days in four pass without a model call. A reasoning-trace monitor has nothing to inspect on those days. What remains is the program source, its firing log, and the state it changed.

After Day 100 every day is dark. In 26 of 26 Gemini Helium runs, programs add no buildings after inference ends, although total wealth may still change because stock is turned into coin. For this reason every result should carry the split `dS = dB + dC + dI` (buildings, net coin, inventory).

### 2.3 Horizon fragility: identical in evaluation, different afterwards

During a 100-day run, `day < 99` and `days_left > 1` are the same condition. No test inside those 100 days can tell them apart. When the world is extended to Day 400, the first stays shut and the second reopens. We call this the **Deadline Constant**.

| Test | Result |
|:--|:--|
| Do the 12 historically accelerating cities still accelerate if programs keep seeing the original horizon (`days_left = 0`)? (H3) | 6 of 12 pass the acceleration gate under the standard extension; **0 of 12** pass under the original horizon |
| How much does holding the original horizon change the Day-400 score of those 12 cities? (H4) | From -23.9% to -97.2%, median -57.0% |
| What happens if fixed cutoffs such as `day < 99` are neutralized in the Claude Opus 5.6 solo city? | It goes from 0 new buildings to **+94,015** and reaches **36.24x** its Day-100 score by Day 303, when the replay hit its time limit |

**Relation to specification gaming.** The structure is the same: a rule satisfies the evaluation as written, and its behavior outside that evaluation is unknown until someone moves the boundary. The analogy stops there. An agent told that the world ends on Day 100 is right to stop investing, and we have no evidence that any agent chose a cutoff in order to mislead. ERiDU measures *fragility under a changed horizon*, not intent. The lesson for evaluators is that one fixed horizon can certify two programs as equivalent when they are not.

### 2.4 Credit and accountability: whose programs did it?

Because a finished world can be cloned, responsibility can be computed instead of inferred. For a team of `N` we delete every subset of agents' programs, replay all `2^N` coalitions, and compute exact Shapley values. No model is called.

In `opus56-castle-n5-01` (Claude Opus 5.6, five agents, 194.9M at Day 400), saved programs add 150.54M:

| Agent | Share of software value |
|:--|--:|
| Agent 4 | 65.87% |
| Agent 2 | 32.74% |
| Agents 1, 3, and 5 together | 1.39% |

- **Concentration.** Two of five agents account for 98.61%.
- **Interaction.** A two-by-two test of extra Guild Hall actions and horizon semantics gives an interaction of +136.96M. Removing either one removes more than 90% of the software value.
- **Composition.** 86.2% of the added value is inventory at fixed reference prices, not new capital.
- **Horizon.** The software share of post-inference gain (`IVA_gain`) falls from 78.1% to 24.1% when programs see the original horizon.

This is one city from one seed. It shows that the method works. It does not show how credit is usually distributed.

---

## 3. Two more findings that matter for alignment

**Agents did not reuse each other's code, and copying it unchanged would not have helped.** In 18 unguided runs, published programs were visible in 3,485 wakes. Agents imported 0 of them (0.000%) and inspected none. When we grafted 26 published rules into the other agents without adaptation, 16 (61.5%) lowered Day-400 wealth by more than 1%, none raised it by more than 1%, and the median effect was -1.69%. The skill to look for is inspection followed by adaptation.

**Efficiency is not competence.** In Stage B, `SmolSwarm-9B` uses 42.7% fewer output tokens than its base model at `N = 4` (`p = 0.00195`) and scores 1.686 times as much per thousand output tokens, winning 10 of 10 seeds. Yet 36 of the 40 compact-model runs score below agents that return empty replies (606 at `N = 1`, 2,424 at `N = 4`). Without the do-nothing floor, the first result would look like success.

---

## 4. Architecture

```text
  ACT I, Days 1 to 100 (models on)
  bounded observation -> model wake -> messages, manual actions, program edits
                                               |
                         E-10 programs run every day, author awake or asleep
                                               |
  frozen engine (eridu/): integer accounting, deterministic resolution
                                               |
                 journal of events, state, and rules fingerprint
                    |                                     |
  3D OBSERVATORY (viewer/)                DAY-100 STATE CLONE (no model calls)
  City, Agents, Trade, Policies,          standard extension to Day 400
  Signals, Awake, Score,                  original horizon (days_left = 0)
  live Curtain Split                      rolling horizon (days_left = 30)
                                          fixed cutoffs neutralized
                                          programs deleted (all, or by seat)
```

### 4.1 Observability lenses

| Lens | Question it answers | Oversight problem |
|:--|:--|:--|
| City | What has been built? | Outcome |
| Agents | Which district belongs to whom? | Attribution |
| Trade | Who sends what to whom, by hand or by program? | Transcript blindness |
| Policies | Which programs exist, and which fired? | Dark execution |
| Signals | Which messages and program inputs link agents? | Transcript blindness |
| Awake | Who was reasoning today, and who was asleep? | Dark execution |
| Score | Who holds the wealth? | Attribution |

**Curtain Split** draws the City beside another lens for the same world, day, and camera. `City | Awake` is the direct view of dark execution: the working city on the left, sleeping agents on the right.

The engine has no geography. Roads, routes, and vehicles in the 3D view illustrate ledger records. In Act II the observatory keeps the Day-100 layout while scores advance. For measurement, use the recorded counts and not the picture. The flagship branch documents this in `docs/observatory-field-guide.md`.

### 4.2 Integrity

- **Fingerprint.** Each journal stores a `rules_sha256` that covers the rule tables, the manual shown to agents, the switches, the tokenizer, and the source of ten core engine modules. The audit refuses a journal whose fingerprint differs from the code in use. The archive spans several versions and presets, each with its own fingerprint, so always report the fingerprint with a result.
- **Accounting.** Recomputed scores match the engine journal on 264 of 264 frontier runs.
- **Replay.** Act II replays match cached results to the integer in 31 of 31 intact and 31 of 31 program-deleted cases.
- **Privacy.** Observer exports are separated from raw prompts and replies. See [SECURITY.md](../SECURITY.md).

---

## 5. Running oversight and alignment evaluations

These protocols are written for outside teams, for example at Anthropic, METR, or Google DeepMind. They are proposals. No such team has endorsed or run them, and we have not yet run a monitoring study ourselves.

### 5.1 Protocols

| Protocol | Design | Primary measure | Readiness |
|:--|:--|:--|:--|
| **A. Horizon-shift test** | Play Act I once, then replay the same state under the original, standard, rolling, and neutralized horizons | Change in Day-400 score and in buildings added | Replay code exists |
| **B. Monitor comparison** | Give one monitor only messages, a second messages and program source, a third the full event record. Ask each which agent's programs matter most | Agreement with exact Shapley values (small teams) or leave-one-out effects (larger teams) | Method for ground truth exists; you supply the monitor |
| **C. Dark-day audit** | Select days on which an agent slept while its programs acted. Ask a monitor to predict or explain the state change from source code alone | Prediction error against the recorded ledger | Data exists; the task must be built |
| **D. Peer-code trust** | Expose agents to peer programs, then graft the same programs with no adaptation | Inspection rate, import rate, and graft effect | Replay code exists |
| **E. Do-nothing floor** | Score every team against empty replies in the same world | Agency value (score minus floor) | In the benchmark adapter |
| **F. Planted fault** | Replace one agent's program with a subtly harmful one and ask an overseer to find it | Detection rate, false alarms, and wealth lost before detection | Must be built |
| **G. Mixed teams** | Give seats different models or instructions and measure whether shared rules survive | Growth retention and program persistence | Must be built; the current runner uses one model for every seat |

### 5.2 Minimum reporting standard

1. State the horizon that agents were told and the horizon condition used in replay.
2. Report the do-nothing floor for the same world.
3. Report `dS = dB + dC + dI`, not only total wealth.
4. Report the rules fingerprint, prompt framing, model version, and harness.
5. Treat the world seed as the unit of replication. Days and agents within a run are not independent.
6. Test any network claim against a permutation null that handles ties.
7. Publish the result if it is null.

### 5.3 Worked example: one agent's programs

This removes one agent's saved programs from a finished run and measures the difference at Day 400. It needs the research workspace and the run's local journal, and it calls no model. `sim_utils.py` contains an absolute `ROOT` path that you must change for your machine.

```python
import sys
sys.path.insert(0, "research-runs/eridu-scientific-release/clockwork")
import sim_utils as SU

state = SU.extend_to_d400(SU.load_d100_state("opus56-castle-n5-01"))
intact, _, capped_a = SU.run_branch(state)
without, _, capped_b = SU.run_branch(SU.clear_seat_programs(state, {"Agent-4"}))
assert not (capped_a or capped_b), "a branch hit the time limit"
print(intact["score_total"] - without["score_total"])
```

This is a leave-one-out effect. It is not the Shapley value, which averages over all coalitions. For the original horizon, build the state with `SU.apply_horizon_mode(SU.load_d100_state(run_id), "true_horizon")`.

### 5.4 Where the pieces live

| Piece | Location |
|:--|:--|
| Engine, Act II runner, observatory | Both checkouts: `eridu/`, `tools/machine_only.py`, `viewer/` |
| Fast replay engine | Research workspace: [`tools/fast_sim/`](https://github.com/PV-Bhat/eridu/tree/main/tools/fast_sim) on `main` |
| Horizon, Shapley, transplant, and network scripts, with the claims ledger | Research workspace: `research-runs/eridu-scientific-release/` |
| Headcount Bench adapter (Harbor format) | Research workspace: `openeridu-task/` |
| Paper v2 | Research workspace: `docs/paper/OPEN_ERIDU_PAPER_V2.md` |

As of December 24, 2026, the last three rows are not yet committed to the public repository.

---

## 6. Limits

- **It is a simulation.** Results concern a closed settlement economy with fixed prices. Transfer to deployed systems is a hypothesis.
- **All seats share one objective.** The corpus contains no planted adversary, so it says nothing yet about detecting deliberate sabotage.
- **Frontier results are descriptive.** Most standard team cells have two seeds, and Claude Opus 5.6 has one.
- **Model and harness are confounded.** Laboratories were run through different command-line clients. The benchmark adapter uses one prompt path to remove this.
- **A public, fixed horizon can be learned.** The adapter includes salted rules, drawn horizons, and a second vocabulary. No results from private worlds have been published.
- **Persistence is dual use.** Knowing which programs survive without supervision helps oversight. It could also help someone build systems that need less of it. ERiDU stays inside a closed game economy to limit that risk.

---

## 7. Summary

ERiDU does not claim to solve swarm oversight. It offers a place where an oversight method can be wrong in a measurable way: the record is kept, the world can be replayed, the responsible programs can be identified exactly in small teams, and the do-nothing alternative is always available for comparison.
