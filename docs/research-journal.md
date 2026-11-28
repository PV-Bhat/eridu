# Research journal

Dated entries, newest first. Each entry records where the research stands and what the owner wants to test next.
Run details live in `docs/run-notes/`, and designs live in `docs/proposals/`.

Research question: which structures let agent swarms make more economic value with less compute?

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
   - economic machines only (programs, as in E11);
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
  `thrift-dry`, `groups-dry`, `hydrogen-thrift-02-aborted-start`) and the E10 games (`sol-machines-01`,
  `opus-machines-01/02`, `hydrogen-machines-01`, `hydrogen-check-01`, `demo-programs`, `guild-halls-bots`). All 46 game
  folders of Eridu-e10 were moved to `Eridu/runs/from-e10/` (local, untracked), and the ignored working files (briefs,
  review diffs, Sol's E11 reviews) to `Eridu/old-worktree-files/`. Eridu-neon's two game folders were identical
  copies of ones in `Eridu/runs/`.
