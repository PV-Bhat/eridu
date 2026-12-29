# Rebuttal and Reviewer FAQ

**Paper:** `OPEN_ERIDU_PAPER_V2.md` (NeurIPS / ICLR Datasets and Benchmarks; also for Google DeepMind and Kaggle benchmark reviewers)
**Status:** updated December 29, 2026. File paths are relative to `research-runs/eridu-scientific-release/` unless they start with `eridu/` or `docs/`.

Each entry gives a short reply that can be pasted into a rebuttal, the evidence behind it, and what we should concede. Concede first: several of these critiques are correct, and the paper already says so.

| # | Critique | Position | Paper |
|--:|:--|:--|:--|
| 1 | Client software is confounded with model | Correct across laboratories; the main findings do not rest on it | 6.2 |
| 2 | Claude Opus 5.6 has one seed | Correct in the frozen Dec 23 corpus; post-freeze Seed 2 is now complete in Appendix E.2 | 6.2, 4.1, 4.2, E.2 |
| 3 | Act II growth is a `days_left` artifact | Correct, and it is the finding | 4.4 |
| 4 | `IVA_buildings` is always 0 or 1 | Correct; we report the level beside it | 4.5 |
| 5 | SwarmWorld and RELIC did this first | Partly; we concede priority on named points | 6.1 |
| 6 | Too many claims failed | They are reported because they failed | 4.3, 5.2 |
| 7 | A guided run contaminates pooled estimates | Correct; removing it changes no conclusion | 3.2, 6.2 |
| 8 | The Stage B endpoint was changed after the fact | Correct; both versions are reported | 5.3 |

---

## 1. "Each model ran through a different command-line client, so you are comparing clients."

**Reply.** We agree that client and laboratory cannot be separated in this corpus, and Section 6.2 says so. Every Anthropic run used one client, every OpenAI run a second, every Google DeepMind run a third, and every Thinking Machines run an HTTP interface. We therefore make no claim that depends on ranking laboratories. The scaling statistics compare a model's teams with the same model's solos through the same client, and the contrasts we emphasize are between models that share a client. The Act II results involve no client at all, because no model is called after Day 100.

**Evidence.**

- Runs by client: 69 Claude, 55 Codex, 126 agy, 14 OpenAI-compatible HTTP, for 264 in total (`ledger/resource_ledger.csv`, column `backend`).
- Contrasts within one client: Claude Opus 5.6 and 5.5 (retention 0.61 and 0.64, solo wealth 288x apart); GPT-6.2 Astra and Sol (0.65 and 0.85); Gemini 4 Neon, Gemini Helium, and Gemini 4 Hydrogen (0.81, 0.91, and 0.93).
- The Claude and Codex clients ran with tools switched off and no saved session (`eridu/llm.py:162`, `eridu/llm.py:491`).

**Concede.** Using the same client on both sides of a ratio removes a constant client effect. It does not remove a client effect that grows with team size. Only a two-harness control can bound that, and we have not run one. It is on the roadmap (Appendix D).

---

## 2. "The Claude Opus 5.6 results are n = 1."

**Reply.** Correct for the frozen December 23 corpus. There, Claude Opus 5.6 contributes five complete runs, one per team size at $N \in \{1,2,3,5,10\}$, all on Seed 1. Its cells carry a dagger, and we describe its Shapley and ignition results as single-city results. Post-freeze extensions completed through December 29 (Appendix E.2, kept strictly separate from the frozen 304-trajectory corpus) finish the complete two-seed standard grid across $N \in \{1,2,3,5,10,20\}$ (14 runs, including 4 solos: 2 per seed).

**Evidence.**

- *What rests on one seed in the frozen corpus:* retention of 0.61 [0.51, 0.70], whose interval reflects team runs only; compounding loss without ignition lag (Section 4.1); the exact Shapley and factorial analysis (Section 4.2); and the hidden-capacity example (Section 4.4).
- *What does not:* the 12 historically accelerating cities behind H3 and H4 contain no Claude Opus 5.6 run (Table A1). The Helium liquidation result and Stage B are also unaffected.
- *Post-freeze update (December 25 to 29, Appendix E.2):* All 14 standard Claude Opus 5.6 runs ($N \in \{1,2,3,5,10,20\}$ on Seeds 1 and 2, with two solo replicates per seed) are complete. Act I parity stays low across both seeds ($S \le 0.225$ across all team sizes even with all four solos in the denominator, and $S = 0.074$ at $N=10$). In Act II, Seed 2 does **not** reproduce the 150.54M software gain of Section 4.2 (`opus56-castle-n5-02` loses 147,028 with programs intact vs. deleted), confirming that Section 4.2 is a property of that city rather than of the model.

**Concede.** In the frozen corpus, comparing Claude Opus 5.6 and 5.5 compares a one-seed cohort with a two-seed cohort, and the four-solo post-freeze sample spans 330,813 to 4,017,902 (a 12.1x range). We therefore present Section 4.2 explicitly as a single-city causal decomposition, not a model-level guarantee.

---

## 3. "Act II acceleration is an artifact of your engine resetting `days_left`."

**Reply.** Yes. We tested exactly that and our own earlier claim failed (H3). The engine defines `days_left` as total days minus the current day, and the standard extension raises total days from 100 to 400, which reopens every rule that tests days remaining. When the announced horizon is preserved, none of the 12 historically accelerating cities accelerates. We now report `true_horizon` as the primary condition. What remains is a finding about generalization: two programs that act identically through Day 100 can diverge completely when the horizon moves, and an evaluation that ends at Day 100 cannot tell them apart.

**Evidence.**

- Definition at `eridu/machine.py:1560`; the extension sets the new length in `eridu/extend.py`. During Act I, `day < 99` and `days_left > 1` are the same test.
- H3: 0 of 12 cities pass the 1.3 gate at the original horizon (largest ratio 1.252), against 6 of 12 under the extension. The comparison is 6 to 0, not 12 to 0.
- H4: Day-400 score changes in 12 of 12, by -23.9% to -97.2% (median -57.0%), and by more than 10% in 17 of 32 runs overall.
- It is the open guard that matters, not the number it reports: `rolling_30d` is within 1.3% of the extension in all 10 cities that complete both branches.
- The pattern is in the programs: 2,675 of 28,072 policies refer only to `days_left`, and 545 policies in 51 runs contain a fixed cutoff between Day 90 and Day 101.

**Concede.** Agents were told the world ends on Day 100, so a closed guard is not a mistake. The evidence comes from one engine and one way of extending the horizon. Two of the 12 standard branches hit a wall-clock limit, which understates their decline.

---

## 4. "`IVA_buildings` only takes the values 0 and 1, so it is not a metric."

**Reply.** In this corpus it behaves as an indicator, and Section 4.5 says so. In none of the 52 audited pairs did a city add a building after its programs were deleted, so all new buildings are due to programs whenever there are any. We therefore never report the share alone. The level of building value added sits beside it, and the primary share is $\text{IVA}_{\text{gain}}$ with its exact split into buildings, coin, and inventory.

**Evidence.**

- The indicator still separates cases that total wealth blurs. All 26 Gemini Helium runs add zero buildings, yet their programs account for a median 70.5% of post-inference gain (range 41.3% to 92.8%) once inventory is excluded. In 16 of 26 the whole effect is inventory turned into coin.
- The level carries the magnitude. In `opus56-castle-n5-01`, programs add 36,723 buildings and 4.27M of building value, but 86.24% of the 150.54M they add is inventory at fixed prices. A share of 1 would hide that.
- The split holds to the integer in 52 of 52 pairs (`clockwork/act2_3way_decomposition.csv`).

**Concede.** A share between 0 and 1 would need cities that also build without agent programs. We observed none.

---

## 5. "SwarmWorld and RELIC already showed this."

**Reply.** They have priority on important points, and we say which. SwarmWorld [@pal2026swarmworld] showed first that homogeneous agents in a persistent world differentiate and reuse executable artifacts built by peers. RELIC and its companion paper [@du2026relic; @du2026agenticsociology] showed first that governance enforced at runtime can reverse coordination loss and that executable rules outlast full member turnover better than prose. Our question starts where theirs stop: what do agent-written programs do when no agent, original or replacement, ever wakes again?

**Evidence.**

| Point | SwarmWorld | RELIC | Project ERiDU |
|:--|:--|:--|:--|
| Peer reuse | About 95%, implicit, by spatial observation | Rules inherited by successors | 0 of 3,485 exposed wakes, by voluntary import |
| After the original agents stop | Society stays active | Replacement agents continue | No inference for 300 days |
| Credit | Not a focus | Ablations across conditions | Program deletion, exact seat Shapley values, transplants |
| Horizon semantics | Not varied | Not varied | Five replay conditions |

The reuse numbers do not contradict each other. SwarmWorld's agents meet artifacts in space, while ours must choose to open a library. When our prompt asked for reuse, agents made 70 foreign imports over 164 exposed wakes.

**Concede.** We do not claim to discover coordination loss, executable institutions, or stigmergic reuse. We have not run either system's tasks, so the comparison is about design, not performance.

---

## 6. "Half of your hypotheses failed. Is the environment informative, or were you searching for results?"

**Reply.** The failures are part of the contribution. We audited 20 claims against stated gates: 9 survived, 5 were revised, 1 was demoted, and 5 were falsified, including claims from our own earlier draft. Each has a public status and evidence path. The controls that rejected them (a placebo rule, a tie-aware permutation null, exact replay) are released so that others can use them on their own claims.

**Evidence.**

- **H6, communication hubs.** The top Talk and top Automated Trade seats differ on 85.0% of 237 run-days. That looks like separation until one computes the null, which is 92.7% [89.8%, 95.5%]. Observed disagreement is below chance, so we withdrew the claim.
- **C7, centrality as influence.** Across four cities and 35 seats, the correlation between Automated Trade volume and exact seat effect is 0.00, -0.59, +0.10, and -0.16. No layer is consistent.
- **H5, Guild Hall transplant.** The rule alone reached the 1.10x gate in 0 of 5 cities, and the full expansion loop in 2 of 5. The placebo produced exactly zero drift in 5 of 5.

**Concede.** The frontier analyses are exploratory and carry no correction for multiple comparisons. "Survived" means that a claim passed its gate on this corpus. It does not mean that it was preregistered. Only Stage B used a paired confirmatory design.

---

## 7. "A run with library-reuse guidance is pooled with your standard runs."

**Reply.** Correct. `neon-gen1-n10-s101` was found to have its own system prompt hash after the pooled estimates were frozen. It is one of nine Neon team runs in Table 2 and one row in each regression. We disclose it, and we report the estimates without it. No conclusion changes.

**Evidence.**

| Estimate | With the run | Without it |
|:--|--:|--:|
| Neon growth-rate retention | 0.8066 | 0.8100 |
| Team-size effect on growth, $\beta_{\log N}$ | -0.004394 ($t = -8.414$) | -0.004391 ($t = -8.359$) |
| Guild Halls at Day 60 (`log1p_gh60`), $t$ | +13.86 | +13.89 |

Both retention values round to 0.81. The run is not used in Table 1 or in the 18 unguided runs behind the 0 of 3,485 result.

**Concede.** The cleaner choice is to exclude it everywhere. We kept the frozen estimates so that the paper matches the released tables. If a reviewer prefers the exclusion, we should adopt it.

---

## 8. "You changed the Stage B endpoint after seeing the data."

**Reply.** We found an accounting error in the preregistered endpoint, and we report both versions. The original measure, $X_t = (W_t - W_0) - I_t$, subtracts final inventory but leaves the initial inventory inside $W_0$. An agent that does nothing should score zero on a measure of non-inventory change; under $X_{100}$ it scores -86 per seat. The corrected measure, $\Delta K_t = X_t + 86N$, scores it at zero.

**Evidence.**

- The passive agent has $X_{100} = -86$ at $N=1$ and $-344$ at $N=4$, and $\Delta K_{100} = 0$ at both (`ledger/LEDGER_REPORT.md`).
- Runs with a negative value fall from 38 of 40 to 8 of 40.
- The $N=4$ efficiency contrast moves from -0.905 ($p = 0.0117$, apparently favoring the base model) to +0.225 ($p = 0.4395$). The old result came from dividing a negative constant by fewer tokens.
- The correction removes a significant result. It does not create one.
- The headline does not depend on either measure. 36 of 40 runs score below the passive floor on total score at Day 100, and 35 of 40 at Day 400.

**Concede.** The correction is post hoc and should be labeled as such wherever $\Delta K_t$ appears. The efficiency gain is real (0.573x output tokens, 10 of 10 seeds, $p = 0.00195$), but it lowers the cost of underperforming an agent that never replies.

---

## Short answers for a benchmark host

- **Can models memorize it?** The public worlds can be memorized. Private worlds with salted rules, horizons drawn from $U[70,130]$, and a second vocabulary are specified but not yet built. Do not describe them as available.
- **How is a submission verified?** Accounting is recomputed from the engine journal, and Act II replays are deterministic, CPU-only, and need no API keys. Very large cities can exceed a wall-clock limit: 12 of 128 horizon branches did.
- **What is the leaderboard number?** There is none. We report a five-number profile and advise against ranking by raw wealth.

## To settle before submission

1. **Archive links.** Replace the relative distribution paths in `openeridu_croissant.json` with persistent archive URLs (the landing URL is now `https://openeridu.com`), then run the official Croissant validator.
2. **`claims_ledger.csv`.** Row C-08 still gives the H4 range as -70.4% to -97.2%; the data and the paper give -29.2% to -97.2% (full runs, median -60.2%). Several rows also contain unquoted commas and should be quoted for strict CSV parsers.
3. **GPT-6.3 Astra solo replication.** Collect at least five solo runs per seed before making any superlinear parity claim from the post-freeze $N=10$ lead (Appendix E.1).
