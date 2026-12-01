# Research journal

Dated entries, newest first. Each entry records where the research stands and what the owner wants to test next.
Run details live in `docs/run-notes/`, and designs live in `docs/proposals/`.

Research question: which structures let agent swarms make more economic value with less compute?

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

### Next experiments (Sebastian Loeschcke's review; owner: "add everything he's suggested to our list")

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
