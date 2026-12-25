# Research journal

Dated entries, newest first. Each entry records where the research stands and what the owner wants to test next.
Run details live in `docs/run-notes/`, and designs live in `docs/proposals/`.

Research question: which structures let agent swarms make more economic value with less compute?

## 2026-12-17

### Full-Corpus Verification Audit, Tooling Bug Fixes & Overclaim Scrub (Zero Engine Changes)

- **Tooling Bug Fixes (`tools/` & `tests/` only; `eridu/` untouched):**
  1. **`tools/trajectory_genomics.py` (`C-26` threshold fix):** Removed the `N`-scaled absolute floor (`max(250*N, 0.005*V)`, `max(1000*N, 0.03*V)`) that had inflated the silence band to `8.6%–10.6%` of `V` on low-scoring `N=20` runs (misclassifying a `+5.90%V` wake as silent). Replaced with purely scale-invariant relative `|ΔV_proj| / V` thresholds (`>= +3.0%V` exon, `<= -1.5%V` deleterious, `<= 0.5%V` silent, with a `<= 1` coin dust floor only for `V <= 0` protection) plus continuous relative percentiles (`median`, `p90`, `>0.5%V`, `1-5%V`, `>=5%V`).
  2. **`tools/fast_sim/` Day-21 parity fix (`index.py`, `engine_fast.py`, `trajectory_genomics.py`):** Diagnosed the `-78,682` (`hydrogen-contrib-n20-01`) / `-53,252` (`hydrogen-contrib-n20-02`) replay divergence to `BuildingIndex.inbox_waiting` drift when callers invoked `eridu.engine.mark_shown(opened, ...)` directly instead of `FastEngine.mark_shown(...)`, causing spurious "inbox full" direct-message refusals starting Day 7 and diverging in score at Day 21 (`9,396` vs `9,400`). Added `BuildingIndex.sync_inbox_waiting` at the top of `FastEngine.resolve_day`, updated `trajectory_genomics.py` to call `eng.mark_shown`, added regression tests, and verified **100% bit-exact score AND canonical JSON state parity (`diff == 0`)** on `hydrogen-contrib-n20-01` (`304,206`), `hydrogen-contrib-n20-02` (`420,599`), `sol-castle-n20-01` (`1,395,179`), and `neon-contrib-n20-02` (`881,213`).
- **Scrubbed 3 Discredited Overclaims Across Docs (`README.md`, `RESEARCH_AGENDA.md`, `qwen4-swarm-scaling.md`, `PRIORITY_RESEARCH.md`):**
  1. **Mode-A `E-10` Evolution:** Retired `"β = 2.19"` / `"43×"` / `"586×"` headlines (broken-`N=1,2` artifact + mid-run inspection of seeds `{5,6,7}`). On 10 untouched fresh seeds (`301..310`), solo-evolved `Evolve-N1` (`803k` at `N=20`, $\beta_{3..20}=1.038$) outperforms `Evolve-N10` (`630k`, $\beta_{3..20}=0.957$) at every `N`; genuine surviving transfer is `Evolve-N10`'s positive per-seat lift `N=10→20` on `9/10` fresh seeds (median `+71.2%`, $\beta_{10\to 20}=1.66$, `0` debt).
  2. **Wake-Knockout Genomics:** Retired `"86.2%–100% junk DNA / silent wakes"` (threshold-floor + Opus-only + top-30 artifact). Under scale-invariant uniform-40 bit-exact `N=20` audits, `35.0%` of `Sol N=20` wakes exceed `0.5%V` (`75.0% >= 0.1%V`, median `0.231%V`), vs. `12.5%` in `Neon N=20` and `15.0%` in `Opus N=20`.
  3. **Prose Playbook & `contrib` Framing:** Retired `"-70.3% prose playbook collapse"` / `"Monoculture Paradox"` (seed 1 vs 101 confound; on identical seed `101`, `neon-gen2` overtakes `neon-gen1` at Day 148 and wins Day 400 by `+77.2%` with `80.6%` `IVA`) and `"contrib lifts every model"` (`Neon N=5` fell `-24.5%` matched; `Hydrogen` solo fell `19.5k → 17.4k`; `Hydrogen contrib` crosses output parity `1.28×` at `N=5` [`1.14×` D400] yet remains `0.42×` score/wake under compute normalization).
- **Newly Verified Flagship Metrics Integrated:**
  - **Zero-Policy Act II `IVA` (Institutional Value-Added):** Stripping all `E-10` policies at Day 100 isolates compiled institutional compounding from passive physical capital: `63.3%` on `astra-castle-n20-02` (vs `26.9%` on `n20-01`, explaining the Day-167 reversal), `80.6%` on `neon-gen2` (vs `55.0%` on `gen1`), and `33.8%` on completed & cryptographically audited `sol-policyonly-n5-01` (`324,946` D100 / `4.23M` D400, `132` wakes) vs `15.2%` on seed-matched full-chat `sol-castle-01`.
  - **`0 / 3,244` Voluntary Pull-Reuse Funnel:** Across `147` complete (`150` all) unguided multi-agent runs, `17` runs published `72` entries exposed in `3,244` accepted wake prompts across `160` seats, producing **`0 / 3,244` (`0.000%`)** attempted foreign imports (vs `70/70` successful imports driving `3,308` policy firings under explicit prose-playbook reuse instructions).
  - **Non-Monotone `GPT-6.2 Astra` Valley:** `N=2..10` stays strictly below one solo Astra (`0.13×–0.68× V(1)`); completed two-seed `N=20` (incl. `astra-castle-n20-02` `11.05M` D100 / `851.68M` D400) averages `12.42M` (`4.70×` solo, `S(20)=0.235×`, equal-token `S_tok(20)=0.224×`).
  - **Stage-5 SFT Guardrail & Citations:** Added mandatory **`Arm C-ZD` (`swarm_zd@N=1`)** solo teacher control arm + `PR-012` `SmolSwarm` link to `docs/proposals/qwen4-swarm-scaling.md`, updated `PR-011` (`arXiv:2610.22322`, Xu, Qi, Kiruga, Lakkaraju, Du), and noted Kim et al. `260` configs in v3 (`180` in v1/v2).

## 2026-12-06

### ERiDU v11.2 Canonical Re-Analysis Release Lineage (Pillars A, B, C; zero simulator changes)

- **Active sealed canonical generation:** `rel_20261206T130809Z_8db7375e` (manifest `a0bd812602478f95cc9c89b897ed4ad4357646c4b7a0c60a2a395d7671daf8e7`, pointer `ab52a8d6070c1308ee077227bb08f18af3b80d88c2fd741a925e7c60291e3ffe`, results JSON `0eabadc64cf89f2634b5e7293a6e5f396c7488c68be931c7926b341daddd8d28`, report `90323fdc88a6b41a31b7781352805acb916a4ed014f013f29517bcd1ca5074bd`, Figure 1 `8eeae9d1b747f3c4016925f0cc4fc54ca4e663b44e50573fb2feb8eb8e0ea5b1`).
- **Superseded & manually pruned pre-sign-off generations (identical `eridu-v11.2-results.json`, 7 CSVs, and Figures 2–6 across all four):**
  - `rel_20261206T093023Z_f75b1f41` (manifest `69abbba17c9c49560174ba67503ac22041294121f6bfad311862f884351fb0e2`, report `d3e1650115143af0d920952a157718be4b855be09e10af3dca05c7221b8f3725`) — superseded in Gate 2 R33 -> R34 to document orphan stage-lock retirement in Report §6.
  - `rel_20261206T105707Z_92a36af5` (manifest `7799a4504f77681033cb7a6aeff50190007407c699d3d75a3c50138db13c1b82`, report `3746950bf95fae56323d0584dd458325cd100d4767ce8b1f29ce1a44e10ce477`) — superseded in Gate 2 R34 -> R35 to document `.stage_registry.lock`-serialized sentinel retirement and live concurrent-stage verification in Report §6.
  - `rel_20261206T114741Z_a6f74b0d` (manifest `b2928cc179d1d2c169f7e47a1f92116203f43da9d373adb719fa232af7ab0fb7`, report `5e690a22fa26ee83aa9382e65fd6227f52858d47ac46469d54175fae38836b3b`, prior Figure 1 `660c453476661ecfa53740e178635b85a02d9cc58ca1cec46f925e315c28e4a3`) — superseded in Gate 2 R35 -> R36 to add the Astra `N=20` seed-1 conditional 95% interval bar to Figure 1A and document atomic stage presence+ownership resolution in Report §6.

## 2026-12-02

### External reviewer critique, ablation protocol & solo-to-N=20 scaling launch

**Reviewer context:** ML efficiency researcher. Core criterion for multi-agent value: *"a swarm is useful when agents are able to benefit from other parallel threads more than if they simply just ran for longer themselves — even more so if this would be something you could improve with training in your environment."*

**Registered ablations & experimental to-do (owner approved 2026-12-02):**
11. **Complete `N = 1` (solo) & `N = 2` scaling curves across all primary models (`gpt-6.2-sol`, `gpt-6.2-astra`, `gemini-4-hydrogen`, `gemini-4-neon`, `claude-opus-5-5`; Fable deferred until weekend reset).** Run `N = 2` (seeds 1–2) and `10` isolated `N = 1` solo cities per model (`5` on seed 1 + `5` on seed 2, matching `opus-solo-01/02-a..e`) with zero-transport-failure verification (`docs/run-notes/launchers/solo_n2_rigorous_grid.py`) and automatic Act II `machine_only --to 400`. Construct both full `N ∈ {1, 2, 3, 5, 10, 20}` curves and a dedicated **Isolated `k × (N=1)` Extrapolation vs Shared `N = k`** visualization (calibrated against the `StewardCastle` deterministic bot scaling curve to separate structural `ceil(N/3)` castle-order effects from genuine swarm synergy/tax).
12. **Ablation 1 — Communication ON vs OFF at fixed `N` (`N = 5` / `N = 10`):** Three-arm controlled ablation isolating explicit text communication vs stigmergic programming vs pure market coordination:
    - *Arm A (`castle` baseline):* full channels (text messages/posts + public E-10 signals/library + market).
    - *Arm B (`stigmergy_only` / no text chat):* disable direct messages, broadcasts, group messages, and public posts while keeping public E-10 signals, library imports, and market listings/escrow — directly testing the owner's hypothesis that strong models already coordinate primarily via E-10 stigmergy rather than text chatter.
    - *Arm C (`market_only` / no peer comm):* disable text chat AND cross-agent E-10 signals/library imports, leaving only anonymous market listings, orders, and monument escrow.
    *(Executed on an isolated git worktree `exp/comm-ablation` so `main`'s canonical `v11.1` `rules_sha256` `bb110f46...` remains untouched while `v11.1` scaling games finish.)*
13. **Ablation 2 — Equal-Compute Comparisons (`1 agent × k× compute` vs `k agents × 1× compute`):** Run two complementary equal-compute arms (honoring the owner's caveat that giving one agent `k×` actions bypasses multi-actor coordination):
    - *Arm 2a (Autonomous Parallel Solo Extrapolation):* `k` independent `N = 1` cities summed (`k × (N=1)`) vs 1 shared `N = k` city at matched action count and normalized by total tokens / USD.
    - *Arm 2b (Single Agent Running Longer / Higher Effort):* `N = 1` solo cities extended to longer horizons (`300` / `500` days via `--days`) AND `N = 1` at `@high` effort vs `N = 5` at `@low`/`@medium` effort (matched wall-clock compute / token budget) to directly test the *"benefit from parallel threads more than running longer themselves"* criterion.
14. **Trainability / RL Readiness Note:** Document ERiDU's deterministic SQLite journal, scalar verifiable wealth/compute reward, zero-leak audit proofs, and E-10 program compilation as a clean RLVR / multi-agent post-training environment for teaching models stigmergic coordination & voluntary sleep.

## 2026-12-01

### Naming (owner: "should we switch back to naming in v? I will be calling the language E-10 now")

Game builds are numbered on from Agent-Market (v1-v9). The old build tags are renamed in the docs; "E10" now names
the program language (signals and policies), which v10 introduced. Decision IDs E1-E8 stay as they are. The
reviews in `docs/reviews/` keep their original wording, and file names (`e10-*.md`, `e11-*.md`) are unchanged.

| Old name | New name | What it is |
|---|---|---|
| Eridu stage 1 (thrift games) | v10 stage 1 | the base economy, before programs |
| E10 | v10 | economic machines; introduces the language E-10 |
| E11 | v11 | castle levels 2-3, wine, monuments, library (all scaling games) |
| E12 | v11 backend | an OpenAI-compatible model backend; no game change |
| 01ce857 | v11.1 | monument contributor minimums capped at the seat count (only 1-2 agents play differently) |

The viewer is being finished as "ERiDU v11".

### Log of the day

- **Claude grid finished** (`run-notes/claude-scaling.md`): Opus at 3, 10 and 20 agents (seeds 1-2), Fable at 3
  (seeds 1-2), 5 (seed 2), 10 (seeds 1-2) and 20 agents (seed 1), and 10 isolated 1-agent Opus cities. All 100 days,
  all audited. Opus loses score per agent as the group grows (about 3.0k at 3 agents to 1.0k at 20). Five isolated
  Opus cities, summed, made 6-12x one shared 5-agent Opus city, at about 1.75x the cost: the shared Opus cities built
  no monument. Weekly Claude usage went from 69% to 95%.
- **Engine fingerprint immutability (`eridu/_SOURCES`) & OSS release prep**: Legacy `E10:`/`E11:` code comments inside
  the ten fingerprinted engine modules (`eridu/runner.py:_SOURCES`) are deliberately left untouched so `rules_sha256`
  stays bit-for-bit identical (`bb110f46...` for `v11.1` castle) and every archived journal passes `eridu/audit.py`.
  Merged the flagship ERiDU v11 3D Observatory, tracked benchmark corpus (`docs/eridu-v11-corpus.json`, 98 complete runs,
  76 continuations, 22,365 daily points), offline end-to-end smoke test (`tools/smoke_test.py`), and OSS packaging
  (`LICENSE`, `pyproject.toml`, `CITATION.cff`, `CONTRIBUTING.md`, `SECURITY.md`, GitHub Actions CI) onto `main`.

## 2026-11-30

### Next experiments (external review; owner: "add everything suggested to our list")

6. **More Astra seeds at 10 and 20 agents (3 or more each).** Two cities of the same size differ 2.5-6.4x by seed, and
   20 agents has one game. astra-castle-n20-02 is queued for the Codex reset (2026-12-05/06).
7. **Report takeoff day and growth rate, not only the day-100 score.** Takeoff: the day the score per agent first
   passes 10k, 30k and 100k. Growth rate: the score multiple over a fixed span after takeoff (days 80-100), and the
   programs-only growth to day 400. First pass for Astra: `run-notes/astra-scaling.md` (n20-01 took off about 6 days
   earlier and then grew at the same rate as the best 3-agent game).
8. **Trace where the wealth comes from.** Split each city's gains into production, trader sales, tavern and pilgrim
   sales, castle orders and trades between agents. The audit replays every action against the rules; it cannot see
   a rule that is itself exploitable. Start with astra-castle-n20-01 against n3-02 and n10-02.
9. **Isolated cities against one shared city at equal compute.** N single-agent cities, summed, against one N-agent
   city with the same model, seed and days. It keeps autonomous agents and equal compute, and asks whether the swarm
   adds anything. Done: a 1-agent game runs and passes the audit (bots); monuments are buildable by 1 or 2 agents
   (commit 01ce857). Still unequal: open castle orders are ceil(N / 3), so 5 solo cities get 5 orders and one
   5-agent city 2; the solo agent's manual still describes messages and other agents.
10. **Check the 10-to-20-agent drop with more seeds.** Sol, Neon and Terra fall from 10 to 20 agents on 2 seeds each;
    Hydrogen, with 6 seeds, does not (16.3k to 18.0k per agent).

### Log of the day

- **Claude games before the weekly reset (owner: "Opus grid + some Fable").** Opus at 3, 10 and 20 agents (seeds 1
  and 2) and Fable at 3 agents (seeds 1 and 2), 5 agents (seed 2) and 10 agents (seed 1). Launcher
  `run-notes/launchers/claude_grid.py`, two phases over two 5-hour windows. Phase 1 started 23:00 local.

## 2026-11-28

### Where things stand

- **Scaling study (castle preset, 3, 5, 10 and 20 agents):** Terra loses score per agent as the group grows. Sol
  peaks at 10 agents. Neon gains up to 10 agents and is level at 20 (seed 1 only). Score per token rises with group
  size for Sol and Neon, and is flat for Terra. Notes: `run-notes/terra-scaling.md`, `run-notes/scaling-sol-neon.md`.
- **Economic machines:** after day 100, programs alone keep each city growing in a straight line. Tool:
  `tools/machine_only.py`.
- **Open-weight models:** Colab GPUs would not allocate (a Colab-wide shortage). Inkling 2 Mini runs through
  OpenRouter instead. Gemma 4 31B waits for a Colab H100.

### Next experiments (owner)

1. **Buy subagents instead of wakes.** An agent spends its compute on subagents that do work for it, instead of
   buying more wakes of its own.
2. **Buy decision models.** An agent can buy a decision model as a game item.
3. **Deploy decision models instead of policies.** An agent deploys a decision model to act for it between wakes,
   where today it writes a policy program.
4. **Compare the machine types:**
   - economic machines only (programs, as in v11);
   - economic machines plus decision models.

Each arm reports score and compute, so the comparison shows which structure makes more value per unit of compute.

5. **Widen the observability window (owner, 2026-11-28).** Give each agent more context about the rest of the city
   and check whether the dip in coordination efficiency at large group sizes moves with it. Sol's score per agent
   peaks at 10 agents and falls at 20. Neon's cross-agent signal reads fall to zero at 20. Today a wake shows a
   bounded view (`docs/economy-spec.md`, wake prompt; check the current values in `eridu/wake.py` before designing):
   a roster of at most 12 lines (8 contacts, 4 in rotation), contacts and own log over the last 3 days, at most 8
   direct messages and 4 broadcasts per wake, and the top 3 listings per good. At 20 agents an agent sees each other
   seat in its rotation only every 5 days. Hypothesis: if the dip comes from this window, a wider window moves the
   peak to a larger group size; if it comes from coordination itself, the peak stays at 10. Design: the same model,
   seeds and group sizes, with the window as the only change, and prompt tokens reported, since a wider window costs
   compute.

### Log of the day

- **Colab GPUs unavailable.** H100, G4, A100 and L4 would not allocate (a Colab-wide shortage; colabtools issues
  #6319-#6331). The owner moved the open-model runs to OpenRouter with an API key, and asked to keep trying for an
  H100 for Gemma.
- **Backend.** Commit c561761: an OpenRouter provider pin and the cost of each call in every receipt. Full test suite:
  780 passed, 6 skipped.
- **Gemma 4 31B dropped.** The free OpenRouter tier hit rate limits (HTTP 429). On AI Studio it accepts only "minimal"
  and "high" thinking, and "high" returns its thinking inside the reply. The owner dropped Gemma and added Inkling 2
  Small.
- **Inkling grids started.** Inkling 2 Mini and Inkling 2 Small, castle, 3/5/10/20 agents, seeds 1 and 2, 100 days,
  on DeepInfra. Games are comparable with the closed-model games: only the backend modules differ (fingerprint parts
  compared). Details: `run-notes/open-models-openrouter.md`.
- **Record keeping.** Every launcher is now kept in `run-notes/launchers/`, with an index of the runs it started.
- **Scaling results so far (19:31).** Sol, Neon and Hydrogen all peak in score per agent at 10 agents and fall at
  20; Terra peaks at 5; Inkling 2 Mini is flat and Inkling 2 Small rises slightly to 10 (20 not run, budget). The
  shared peak at 10 matches the size at which the wake's 12-line roster still shows every other agent: a hypothesis
  for the observability-window experiment (item 5). Hydrogen notes: `run-notes/hydrogen-scaling.md`.
- **Folder clean-up (owner: "Yes, archive then remove").** Four spare worktrees were removed (Eridu-e10,
  Eridu-e10-next, Eridu-e11-review, Eridu-neon; all their commits were in main). Before that, 18 games that had no
  archive were zipped into `archive/games/` with their `run.sqlite` (the earlier archives leave it out): the thrift
  games (`sol-thrift-01/02`, `astra-thrift-01`, `hydrogen-thrift-01/02`, `neon-thrift-01`, `terra-01`, `terra-smoke-1`,
  `thrift-dry`, `groups-dry`, `hydrogen-thrift-02-aborted-start`) and the v10 games (`sol-machines-01`,
  `opus-machines-01/02`, `hydrogen-machines-01`, `hydrogen-check-01`, `demo-programs`, `guild-halls-bots`). All 46 game
  folders of Eridu-e10 were moved to `Eridu/runs/from-e10/` (local, untracked), and the ignored working files (briefs,
  review diffs, Sol's v11 reviews) to `Eridu/old-worktree-files/`. Eridu-neon's two game folders were identical
  copies of ones in `Eridu/runs/`.
