# Gemini 4 Hydrogen scaling grid, and the last Neon game

Started 2026-11-28 14:06 local. Living record: a new section as each game ends. Launcher:
`launchers/gemini_grid.py` (`hydrogen` and `neon` lanes).

## 1. Question

The same group-size question as `scaling-sol-neon.md` and `terra-scaling.md`: score per agent at 3, 5, 10 and 20
agents on the castle preset, seeds 1 and 2, 100 days, effort medium. Hydrogen joins Sol, Neon, Terra and Inkling 2
Mini (`open-models-openrouter.md`).

## 2. Games

| Game | Model as passed | Stored model | Agents | Seed | Status |
|---|---|---|---|---|---|
| hydrogen-castle-01 | `gemini-4-hydrogen@medium` | `gemini-4-hydrogen-medium@medium` | 5 | 1 | done 2026-11-26 (E11 seed wave), reused as the 5-agent point |
| hydrogen-castle-02 | same | same | 5 | 2 | done 2026-11-26, reused |
| hydrogen-castle-n3-01, -n3-02 | same | same | 3 | 1, 2 | started 14:06 |
| hydrogen-castle-n10-01, -n10-02 | same | same | 10 | 1, 2 | after both 3-agent games pass the audit |
| hydrogen-castle-n20-01, -n20-02 | same | same | 20 | 1, 2 | after both 10-agent games pass the audit |
| neon-castle-n20-02 | `gemini-4-neon@medium` | `gemini-4-neon-medium@medium` | 20 | 2 | started 14:06 (the last game of the Neon grid approved 2026-11-27) |

**Reuse of the 5-agent games.** `hydrogen-castle-01` and `-02` carry the same run fingerprint (`5825bb0c…`) and the
same switches as every Sol, Neon and Terra scaling game, so they are valid 5-agent points.

**Code.** The new games run on e11-build after commit c561761 (fingerprint `ed9774f4…`). The fingerprint parts were
compared with the closed-model scaling games (`open-models-openrouter.md`, section 2): only `llm.py`, `transport.py`
and `runner.py` differ (the HTTP backend, and HTTP 503 waiting like 429). The agy path, the game, its manual and its
rules are unchanged.

## 3. Quota and accounts

- **Plan.** The owner upgraded Google AI Ultra from the $100 tier to the $200 tier on 2026-11-28; the upgrade reset
  the quota (the owner's report). Google's plan page ("Changes to Antigravity plans", antigravity.google): the $100
  Ultra plan has 5x the tokens of the $20 Pro plan, the $200 Ultra plan 20x.
- **Earlier rate.** On the $100 Ultra plan, a 5-agent, 100-day Gemini castle game used about 4-5% of the weekly
  Gemini quota. On the $200 plan the same game should use about a quarter of that; the first games measure it.
- **Account check.** agy's `/usage` names no account, and an unused window's reset time counts from the call, so the
  readings cannot tell accounts apart. A new Google AI Pro account was also signed in earlier on 2026-11-28 (quota
  100%). The quota used per game tells which plan is serving: about 0.75% of the week per 3-agent game on the $200
  Ultra plan, about 12% on Pro.
- **Pacing.** `gemini_grid.py` reads `/usage` every 60 s (no model call). Below 5% of the 5-hour window it stops every
  game of its lane (the journal resumes the same game) and restarts at 20%. Below 5% of the week it stops for the
  owner. Quota at launch: weekly 100%, 5-hour 99-100%.

- **Account confirmed (owner, 2026-11-28):** agy is signed into the Ultra account ($200 tier).
- **Monitoring (owner: "monitor consumption rates relative to my ultra 100 plan").** `launchers/gemini_quota_log.py`
  logs the weekly and 5-hour quota and every Gemini game's committed day every 2 minutes to `runs/gemini-quota.csv`.
  Rates are given per 100 agent-days and per hour, in two units: % of the $200 week, and % of a $100-plan week
  (x4, since the $200 plan has 4x the $100 plan's tokens). The meter moves in whole percents, so one step on the $200
  plan is 4% of a $100-plan week; rates need a few steps before they mean much.

## 4. Isolation check (2026-11-28, before launch)

- agy runs each wake in an empty working directory (`eridu/llm.py`, AgyCLI).
- No `GEMINI.md` or `AGENTS.md` in `~/.gemini`.
- `agy_preflight` passed for `gemini-4-hydrogen-medium` and `gemini-4-neon-medium`: each resolves, uses no tools,
  and carries no hidden context above 12,500 input tokens (`AGY_CONTEXT_LIMIT`). `run_game.py` repeats it at each start.

## 5. Results

Running.
