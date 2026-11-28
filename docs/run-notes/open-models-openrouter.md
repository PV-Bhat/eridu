# Open-weight models in the scaling study (Inkling 2 Mini and Small via OpenRouter)

Started 2026-11-28. Living record: this file gets a new section as each game ends. Launchers:
`launchers/inkling_grid.py`, `launchers/small_grid.py`. Price snapshot: `data/openrouter-prices-2026-11-28.json`.

## 1. Question

Does the group-size curve (score per agent at 3, 5, 10 and 20 agents) that GPT-6.2 Sol, Gemini 4 Neon and GPT-6.1
Terra show also hold for small open-weight models? Same castle preset, same seeds (1 and 2), same 100 days, same
manual. See `scaling-sol-neon.md` and `terra-scaling.md` for the closed-model results.

## 2. Setup

| Item | Inkling 2 Mini | Inkling 2 Small |
|---|---|---|
| Model name in Eridu | `oai:thinkingmachines/inkling-2-mini@medium` | `oai:thinkingmachines/inkling-2-small@medium` |
| Size | 26.4B total, 3.4B active (looped MoE) | larger sibling (OpenRouter lists no size) |
| Host | OpenRouter, pinned to DeepInfra, no fallback (`ERIDU_OAI_PROVIDER=deepinfra`) | same |
| Weights served | fp4 (all OpenRouter providers serve fp4 or nvfp4) | fp4 |
| Price at start (per 1M tokens: input / output / cached input) | $0.075 / $0.30 / $0.015 | $0.285 / $0.95 / $0.0285 |
| Effort | `reasoning_effort=medium`, as the closed models; agents may change it in game | same |
| Max output per wake | 32,768 tokens | same |
| Call timeout | 600 s; 429 and 503 wait and retry | same |
| Request | one user message, the same bytes as the Codex and agy text; no tools; no system message | same |

**Backend.** `eridu/llm.py` `OpenAIHTTP` (commit 3ebb7f4, reviewed by GPT-6.2 Sol, findings fixed) plus commit c561761:
the provider pin, OpenRouter's cost report per call (`usage.cost` -> receipt `cost_usd`), and a pre-flight check that
refuses a call served by another provider. Every receipt records input, cached input, output and reasoning tokens,
and cost in USD.

**Comparability with the closed-model games (verified 2026-11-28).** The run fingerprint (`rules_sha256`) differs:
`ed9774f4…` here, `5825bb0c…` in the Sol, Neon and Terra games. The fingerprint hashes every part separately, so each
part was compared at commit f2b4d41 (the closed-model scaling games) and at the code that ran these games:

| Part | Same? |
|---|---|
| rule tables, manual, contract, tokenizer, automation/traders/switches | same |
| `engine.py`, `rules.py`, `wake.py`, `bots.py`, `automation.py`, `traders.py`, `machine.py` | same |
| `llm.py`, `transport.py` | changed: the new HTTP backend only |
| `runner.py` | changed: HTTP 503 now waits and retries like 429 |

The switches stored in `inkling-castle-n3-01` and `sol-castle-n20-01` are identical. So the game, its prompts and its
rules are the same; only the way a wake reaches the model differs.

**Pre-flight (2026-11-28 12:5x).** `GET /models` lists the model; a tiny call returned `OK` from DeepInfra with 87
prompt tokens (limit 400: no hidden context). A test wake returned valid JSON in 1.1 s for $0.0000455.

## 3. Decisions and paths not taken (with reasons)

1. **Colab GPUs (planned host) would not allocate.** Through the Colab MCP server, H100 and G4 creation failed with
   "Precondition check failed" (several tries on 2026-11-27 and 2026-11-28; `SHAPE_HIGHMEM` for H100 gave "invalid
   argument"). In the browser, an H100 request sat at "Allocating runtime" for over 6 minutes, with the page retrying
   `CreateAssignment` about every 33 s. Public colabtools issues #6319-#6331 (2026-11-25 to 2026-11-28) report the same
   for A100, L4, G4, H100 and TPU v6e: a Colab-wide shortage. A CPU runtime started normally. An L4 runtime was later
   started from the owner's browser notebook; it is not used by these runs. The owner chose OpenRouter with a key
   ("Change of plans. We will use openrouter now") and asked to keep trying for an H100 for Gemma.
2. **Provider choice.** DeepInfra (70 tokens/s, 1.8 s latency on the OpenRouter page) over Prime Intellect's cheaper
   tier (13 tokens/s: about 17 minutes per wake at Neon's output length) and Darkbloom (5 tokens/s). One provider for
   every game keeps provider differences out of the curve and keeps the prompt cache warm.
3. **Key handling.** The owner's key was first stored with angle brackets around it (HTTP 401). The launchers strip
   `<` and `>` in memory. No key value is in any file or log.
4. **Gemma 4 31B, tried and dropped.**
   - OpenRouter's free Gemma 4 31B is served only by Google AI Studio; its pre-flight got HTTP 429 and one tiny wake
     took 240.6 s of retries.
   - With the owner's own AI Studio key (`models/gemma-4-31b-it`): `reasoning_effort` "medium" and "low" give HTTP 400
     ("Thinking level is not supported"); "minimal" and "high" work. At "high", the thinking comes back inside the
     reply text as `<thought>…</thought>` even with `include_thoughts: false`, and `completion_tokens` leaves the
     thinking out. Eridu's reasoning guard does not catch `<thought>`, so "high" would need a backend change.
   - A smoke test at the default (no thinking) started 13:06 and was still on day 5 at 13:18, throttled by AI Studio.
     Stopped and moved to `runs/_stopped/gemma-castle-smoke-01`.
   - The owner dropped Gemma ("I think gemma models will break the game logic. Let's stick to inkling 2 small") and
     added Inkling 2 Small in parallel.
5. **Spend guard (Small).** The key has a $15 limit. `small_grid.py` checks the remaining limit every 60 s and stops
   its games (journals resume later) below $1, so a lack of credit never turns into failed wakes. Before each group
   size it projects that step's cost from the finished Small games and does not start a step that would not fit.

## 4. Smoke tests (3 agents, 5 days, seed 1)

| | Inkling 2 Mini | Inkling 2 Small |
|---|---|---|
| Wall time | 57 s | 375 s |
| Wakes (all transport ok, all accepted, payload intact) | 16 | 16 |
| Input / cached / output / reasoning tokens | 207,216 / 147,456 / 16,930 / 16,057 | 213,570 / 147,072 / 67,416 / 61,929 |
| Cost | $0.0118 | $0.0872 |
| Score day 5 | 104 | 139 |
| Actions in 5 days | 14 | 38 |

Both played the game normally: build, deliver, upgrade, settings, sleep, lookups (`read`), messages, effort changes.

## 5. Results (100 days, castle)

### Inkling 2 Mini

Numbers from `launchers/run_stats.py` (the receipts). "Accepted wakes" counts wakes; a failed attempt that was retried
on the same day is listed under "Failed attempts".

| Game | Score | Per agent | Accepted wakes | Failed attempts | Days with no wake | Actions | Input / cached / output / reasoning tokens | Cost | Wall time |
|---|---|---|---|---|---|---|---|---|---|
| n3-01 | 1,608 | 536 | 98 | 0 | 42 | 49 | 1,310,871 / 1,166,976 / 66,243 / 60,077 | $0.048 | 8 min |
| n3-02 | 2,290 | 763 | 162 | 0 | 36 | 71 | 2,227,055 / 2,023,808 / 151,518 / 140,355 | $0.091 | 15 min |
| n5-01 | 1,631 | 326 | 203 | 2 (429) | 23 | 119 | 2,767,084 / 2,511,104 / 141,661 / 126,356 | $0.099 | 13 min |
| n5-02 | 2,049 | 410 | 179 | 3 (429) | 30 | 99 | 2,444,841 / 2,143,360 / 158,950 / 146,034 | $0.102 | 14 min |
| n10-01 | 5,570 | 557 | 224 | 0 | 12 | 140 | 3,043,893 / 2,710,016 / 142,659 / 128,209 | $0.109 | 7 min |
| n10-02 | 5,475 | 548 | 251 | 0 | 18 | 155 | 3,402,089 / 3,071,872 / 142,581 / 127,626 | $0.114 | 7 min |
| n20-01 | 10,069 | 503 | 459 | 0 | 4 | 295 | 6,293,837 / 5,586,944 / 227,480 / 199,956 | $0.205 | 8 min |
| n20-02 | 11,442 | 572 | 404 | 0 | 8 | 229 | 5,617,376 / 4,892,928 / 209,504 / 182,992 | $0.191 | 8 min |

**Grid done (13:44:50).** Total cost $0.96 for the 8 games plus $0.012 for the smoke test. Median score per agent:
650 (3 agents), 368 (5), 553 (10), 538 (20). Seeds agree closely at 10 and 20 agents and less at 3 and 5, where one
passive agent moves the total. No clear group-size effect: Mini makes about the same per agent at 3, 10 and 20, with
a dip at 5. Score per 1,000 tokens: 1.2 (n3-01), 1.0 (n3-02), 0.6 (n5-01), 0.8 (n5-02), 1.7 (n10-01), 1.5 (n10-02),
1.5 (n20-01), 2.0 (n20-02); tokens are input plus output, as in `tools/scaling_plot.py`; the closed models: Terra about 4, Neon 33-58, Sol 49-102.

**Archives.** `archive/games/inkling-castle-*.zip` (9 files): the export (observer and private, with every wake
attempt and its receipt), `APPROVAL.txt`, the game log, the live-export log, and `machine_only.json` (programs only to
day 400, `tools/machine_only.py`), the same layout as the closed-model archives. `run.sqlite` stays local, as before.

Every accepted wake had its payload intact. The low scores come from very passive play: in n3-01 no agent woke on
42 of the 100 days, and the three agents took 49 actions in all. For scale, Terra scored about 18,000 at 3 agents
with about 200 wakes per game. At 10 agents each agent woke only 22-25 times in 100 days.

**Rate limits.** The 5-agent games had 5 attempts fail with HTTP 429 (days 21, 35 and 49), while the Small grid
was starting on the same key. Each was retried at once on the same day and accepted on the second attempt, so no
agent lost a wake. No try was aborted.

**Reply detail.** 10 of the stored replies in these six games hold more than one JSON object (the model repeated its
object, or added a fragment after it). The runner reads the first object; those wakes counted as accepted.

### Inkling 2 Small

| Game | Score | Per agent | Accepted wakes | Failed attempts | Days with no wake | Actions | Input / cached / output / reasoning tokens | Cost | Wall time |
|---|---|---|---|---|---|---|---|---|---|
| n3-01 | 848 | 283 | 194 | 0 | 23 | 136 | 2,823,785 / 2,362,624 / 679,856 / 618,851 | $0.845 | 48 min |
| n3-02 | 2,595 | 865 | 260 | 0 | 8 | 161 | 3,803,809 / 3,196,544 / 856,888 / 779,564 | $1.078 | 54 min |
| n5-01 | 4,377 | 875 | 357 | 0 | 0 | 228 | 5,198,399 / 4,363,264 / 1,102,691 / 1,000,289 | $1.410 | 63 min |
| n5-02 | 5,285 | 1,057 | 390 | 1 (empty reply) | 0 | 290 | 5,796,791 / 4,791,296 / 1,392,293 / 1,275,311 | $1.746 | 65 min |
| n10-01 | 8,863 | 886 | 604 | 2 (empty reply) | 0 | 385 | 8,986,207 / 7,436,544 / 1,847,677 / 1,667,290 | $2.409 | 69 min |
| n10-02 | 11,003 | 1,100 | 816 | 2 (empty reply) | 0 | 547 | 12,241,641 / 10,023,552 / 2,813,934 / 2,538,163 | $3.591 | 78 min |

**Track done (16:45:45).** The launcher stopped before the 20-agent step: projected $14.77, with $2.86 left on the
key (the owner's $15 cap). Median score per agent: 574 (3 agents), 966 (5), 993 (10). Total cost of the 7 Small
games: $11.17 (smoke $0.087; 3 agents $1.92; 5 agents $3.16; 10 agents $6.00).

**Empty replies.** 5 attempts failed with "openai: empty reply": the model spent 900-4,400 output tokens on
reasoning and returned no answer text. Each was retried at once on the same day and accepted; no try was aborted
and no agent lost a wake. Replies with more than one JSON object grew with group size (20, 25, 37, 62 per game at 5
and 10 agents); the runner reads the first object.

**Archives.** `archive/games/inklingsmall-castle-*.zip` (7 files), the same layout as the Mini archives, each with
`machine_only.json` (programs only to day 400) except the 5-day smoke test.

Small wakes more often and acts more than Mini (136-161 actions against 49-71), but its 3-agent scores are no higher
(848 and 2,595 against Mini's 1,608 and 2,290). About 91% of its output is reasoning, which is most of its cost:
$0.0032 per agent-day over the two games (the smoke test's $0.0058 overstated it). 9 replies per game hold more than
one JSON object (the runner reads the first).

**Budget.** The owner capped this track at the key's $15 limit ("$50 is too much ... I would instead put that same
money into a subscription that will give us far more compute"). At 14:22 the 5-agent step was projected at $3.85
with $12.03 left, so it started; the 10-agent step (about $7.70 at the same rate) is checked when it is due.

## 6. Open items

- Fill the empty cells (wakes, tokens, cost) for every game from the receipts when the grid ends.
- Charts with `tools/scaling_plot.py` next to Sol, Neon and Terra.
- Archive each game to `archive/games/*.zip` as the closed-model games.
