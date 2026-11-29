# Run launchers

These are the exact scripts that started each game, kept so that every run can be traced to its launch settings. Each
launcher reads API keys from the owner's user environment when it runs; no key value is stored here. Paths inside them
point at the owner's machine.

| Launcher | Runs |
|---|---|
| `inkling_grid.py` | `inkling-castle-smoke-01`, `inkling-castle-n{3,5,10,20}-0{1,2}`: Inkling 2 Mini on OpenRouter, pinned to DeepInfra |
| `small_grid.py` | `inklingsmall-castle-smoke-01`, `inklingsmall-castle-n{3,5,10,20}-0{1,2}`: Inkling 2 Small on OpenRouter, pinned to DeepInfra; spend guard and per-step cost check |
| `astra_grid.py` | `astra-castle-n{10,20,3}-0{1,2}`: GPT-6.2 Astra through Codex, seed 1 first, 600 s timeout, Codex quota log and projection |
| `astra_grid2.py` | Replaced `astra_grid.py` at 21:29: adopts the running game, runs until Codex has under 2% and pauses; restart it after the reset to resume |
| `codex_tiny.py` | Times one-word Codex calls (Astra service check before a run) |
| `gemini_grid.py` | `hydrogen-castle-n{3,10,20}-0{1,2}` and `neon-castle-n20-02`: agy, paced against the Gemini quota ($200 Ultra plan) |
| `hydrogen_grid2.py` | `hydrogen-castle-n{3,5,10,20}-0{3..6}`: two more Hydrogen grids, two games at a time, big games gated on Astra and free memory |
| `reap_live.py` | 2026-11-29: stops live exporters that the two launchers above start, until those launchers exit (they were started before live export became opt-in) |
| `gemma_grid.py` | `gemma-castle-smoke-01` (stopped on day 5; in `runs/_stopped/`): Gemma 4 31B on Google AI Studio |
| `terra_grid.py`, `scale_grid.py`, `scaling_queue.py` | Terra, Sol and Neon scaling grids (castle, 3/5/10/20 agents) |
| `neon_step3.py`, `neon_n10_guard.py`, `neon_resume.py` | Neon scaling games paced against the Gemini 5-hour window |
| `run_with_codex_timeout_e11.py` | Wraps `tools/run_game.py` for GPT models with a 600 s Codex timeout |
| `wave1.py`, `hydrogen_pair.py`, `queue_hydrogen.py`, `chain_runs.py` | E11 castle seed waves and the Hydrogen pair |
| `watch_run.py`, `every10.py` | Watchers that report progress during a run |
| `bot_scale.py` | The bot group-size check (castle bot at 5, 10, 20 agents) |
| `astra_series.py`, `milestones.py` | Analysis helpers for the score curves |
| `gemini_quota_log.py` | Logs agy Gemini quota and every Gemini game's day every 2 min to `runs/gemini-quota.csv`; `report` gives the rate in $200-plan and $100-plan terms |
| `agy_watch.py`, `agy_health.py` | Watch and check the agy games during the Antigravity update (failed wakes, version change) |
| `run_stats.py` | Per-game health, tokens and cost from the receipts (used for the open-model tables) |

**Live export is opt-in (2026-11-29, owner: "Yes of course").** `astra_grid2.py` and `hydrogen_grid2.py` start
`tools/live_export.py` only when `runs/<name>.watch` exists. The exporter copies and re-exports the whole database
every few seconds: about 350 MB for 3 agents and 1.1 GB for 20. Three exporters left the PC with 420 MB free. Every game
still writes its own final export at the end, so no data is lost.

**Gemini console windows (2026-11-29).** With Windows Terminal as the default terminal, agy's helper consoles piled up
as 33 windows in one Windows Terminal process, which froze. The owner switched the default terminal to Windows Console
Host. agy's consoles now stay on hidden_launch's hidden desktop.
