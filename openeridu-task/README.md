# Headcount Bench by Open ERiDU

A deterministic, judge-free benchmark built on **Project ERiDU** with two questions:

1. Does a model stay productive when it works in a team?
2. Do the programs it writes keep creating value after its inference stops?

Every score is an integer computed by a frozen settlement engine. The verifier needs a CPU and no model calls.

Related links: [Research Workspace](../README.md) | [Reproducibility Guide](../REPRODUCE.md) | [ERiDU Explorer](https://openeridu.com)

## Quickstart

From the repository root, with Python 3.12 (`pytest` and `tiktoken==0.14.0` installed):

```bash
# The empty-reply floor. No API calls. Expected score: 606 at N=1, day 100.
python openeridu-task/environment/entrypoint.py --mode passive

# The scripted reference bot, all team sizes of a track.
python openeridu-task/environment/entrypoint.py --mode bot --team-sizes track --out runs/bot

# The verifier suite.
python -m pytest openeridu-task/tests/test_outputs.py -v
```

A model run, through any OpenAI-compatible endpoint:

```bash
export KAGGLE_PROXY_URL=https://<proxy>/v1     # or OPENAI_BASE_URL
export KAGGLE_PROXY_TOKEN=...                  # or OPENAI_API_KEY
python openeridu-task/environment/entrypoint.py --mode proxy --model <id> \
    --track institutional --team-sizes track --out runs/<id>
```

An interrupted run resumes with the same command. `--rescore runs/<id>` recomputes a finished run from its evidence.
Endpoints that refuse `max_tokens` need `--token-limit-field max_completion_tokens`. Endpoints that refuse
`reasoning_effort` need `--effort-mode none`; then a seat's effort purchase has no effect, so report it.

Container:

```bash
docker build -t headcount-bench openeridu-task/environment
docker run --rm --network none headcount-bench
```

## Tracks

| Track | Team sizes | Private horizon | Public horizon | Act II | Private worlds |
| :--- | :--- | :--- | ---: | ---: | ---: |
| `screening` | 1, 3, 5 | uniform 50 to 70 | 60 | none | 5 |
| `institutional` | 1, 5, 10 | uniform 70 to 130 | 100 | 200 days | 10 |

One command plays one world. A season score aggregates the `result.json` files of its worlds.

## The five numbers

| Field | Meaning |
| :--- | :--- |
| `log_solo_wealth` | Natural log of final total wealth at N=1 |
| `growth_rate_retention` | Mean team growth rate over solo growth rate, second half of the run |
| `score_per_1k_weff` | Score per 1000 newly generated tokens (output plus reasoning) |
| `true_horizon_iva_buildings` | Share of post-inference building value that exists because of saved programs |
| `passive_floor_av_n` | Score minus the empty-reply score of the same world; negative means worse than doing nothing |

The last three describe the largest completed team (`reference_n`). A number is `null` when the run lacks the cells it
needs. Do not rank by one of them alone: raw wealth is heavy-tailed.

Every cell also carries the exact split `dS = dB + dC + dI` (building book value, coin minus debt, goods). `dS` comes
from the engine's own wealth function, so a nonzero residual exposes an accounting error, and the schema refuses it.

## Why the comparison is fair

- **One prompt.** Every model gets the same system and user messages over plain HTTP. No vendor CLI adds its own.
- **One meter.** `W_eff` counts output plus reasoning over committed days, whether a provider reports reasoning inside or
  beside the completion. Tokens of aborted tries and attempts without usage are listed apart.
- **Published rules.** Proxy runs use the frozen `eridu.runner.play`: retries, model pins, stop rules, SQLite journal.
  Before scoring, the engine's audit replays the whole game from the stored replies.
- **Honest horizon.** In Act II, programs keep seeing zero days left, so a hard-coded or announced stop is not hidden.

## Private worlds

Set `OPENERIDU_PRIVATE_SALT` (16 bytes or more) in the evaluator only, then add `--split private --world-index K`.

1. **Rules.** HMAC-SHA256 of the salt perturbs prices, bills, yields, orders and starting goods. Each table is checked
   for positivity, an affordable first chain and conservation of value.
2. **Horizon.** Drawn per world. No prompt or program term contains a fixed length.
3. **Skin.** `--skin supply_chain` renames the world (`grain` to `silicon`, `castle` to `datacenter`) through a word
   permutation. It is invertible on any text. A loopback test plays one short game in both skins and compares them.

Before a season opens, run `--mode bot` on each world and drop those where the bot does not beat the floor.

## Known limits

- The engine has integer prices and one-to-one recipes. Raw goods therefore keep price 1, and the recipe perturbation is
  the yield per worker, not the input count.
- The audit proves that a journal follows from its stored replies. It cannot prove which model wrote them, or that the
  reported token counts are true. Compare `proxy_calls.jsonl` with the proxy's own log for that.
- Quotas on message bytes and wake size apply to the canonical wording, so token counts differ slightly between skins.
- An empty completion from a model counts as a failed wake, as in the published runs. Three failed days in a row stop
  the run. The passive control stands for a valid reply without instructions.
- `task.toml`, `tests/test.sh` and the reward file follow our internal Harbor specification. They have not been checked
  against a live Harbor installation.

## Files

| Path | Role |
| :--- | :--- |
| `task.toml` | Manifest, tracks, limits |
| `instruction.md` | Prompt template; `environment/instruction.md` is its copy in the build context |
| `environment/entrypoint.py` | Harness, controls, scoring, Act II forks |
| `environment/private_world_spec.py` | Salted rules, horizons, skins |
| `environment/engine/` | Byte copy of the frozen `eridu/` and `tools/fast_sim/`; a test compares them |
| `environment/Dockerfile`, `environment/requirements.txt` | Container with pinned packages |
| `tests/metrics_schema.json` | Schema of `result.json` |
| `tests/test_outputs.py`, `tests/test.sh` | Verifier suite and its Harbor entry |
| `solution/solve.sh` | Reference solution (the bot) |
