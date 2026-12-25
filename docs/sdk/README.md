# Open Eridu Corpus Python SDK

Zero-external-dependency Python 3.10+ research SDK for querying archived Open Eridu corpus manifests (`eridu-all-runs-corpus.json` and `docs/eridu-v11-corpus.json`) and inspecting read-only `runs/<run>/run.sqlite` journals plus Act II `machine_only.json` trajectories.

## 5-Line Quickstart

```python
from eridu_corpus_sdk import EriduCorpus, EriduRun

corpus = EriduCorpus.load()  # auto-resolves 199-world v2.0 corpus (or pass explicit path)
accel = corpus.by_treatment("standard").by_regime("accelerating").with_min_act2_multiple(50.0)
print(corpus.to_latex_table(view="leaderboard", caption="Open Eridu 9-Model Leaderboard"))
with EriduRun.open("runs/astra-castle-n3-02/run.sqlite") as run:
    print(run.total_wakes(), len(run.policies()), round(run.act2_trajectory().multiple, 2))
```

## Supported Corpus Archives

- **Canonical 199-world archive (`eridu-v11-corpus-2.0`):** `199` complete 100-day worlds (`149` standard framing, `50` cooperative `contrib` framing), `179` Act II autonomous continuations (`20` Act I only), `4` labs, `9` models, `189.33x` peak multiple (`astra-castle-n3-02`: `1,183,411` to `224,058,891`), and `851.68M` peak Act II score (`astra-castle-n20-02`: `113.97M` Day-167 sibling overtake, `77.07x`).
- **Bundled v1.0 snapshot (`docs/eridu-v11-corpus.json`, `eridu-v11-corpus-1.0`):** `98` complete worlds (`76` Act II continuations, `22` Act I only, `4` labs, `9` models).
- Override discovery paths with `ERIDU_CORPUS_PATH` and `ERIDU_RUNS_DIR`, or pass `path` and `runs_dir` explicitly to `EriduCorpus.load(path, runs_dir=...)`.

## API Reference

### `EriduCorpus`

| Method | Purpose |
|---|---|
| `EriduCorpus.load(path=None, *, runs_dir=None, prefer_v2=True)` | Load a v1.0 or v2.0 corpus JSON manifest. |
| `filter(model=..., lab=..., n_agents=..., treatment=..., regime=..., min_act2_multiple=..., has_act2=..., seed=..., predicate=...)` | Return a new filtered `EriduCorpus` (chainable; parent view stays immutable). |
| `by_model(...)`, `by_lab(...)`, `by_n_agents(...)`, `by_treatment(...)`, `by_regime(...)`, `with_act2(...)`, `with_min_act2_multiple(...)` | Chainable shorthand filters. `treatment` accepts `"standard"`, `"contrib"`, `"castle"`, `"solo"`, `"standard_solo"`, `"contrib_solo"`. |
| `sorted_by(key, reverse=True)`, `top(k, by="act2_multiple")` | Rank runs by any attribute or callable. |
| `corpus_summary()` | Verified canonical counts, regime counts, and flagship peaks. |
| `model_leaderboard(sort_by="median_score")` | Per-model scorecard (`ModelLeaderboardRow` list). |
| `scaling_table(treatment="standard", bot_ref=None)` | Per-`(model, N)` scaling metrics, matched-seed raw synergy, bot-adjusted synergy, and Coasean hurdle (`ScalingRow` list). |
| `wake_curve_matrix(days=range(1, 101), *, runs_dir=None, as_fraction=False, strict=False)` | Read exact committed Day 1..100 wake counts (or fractions) from `runs/*/run.sqlite` (`WakeCurveMatrix`, with `.mean_by_day()`, `.median_by_day()`, `.to_csv()`). |
| `regime_breakdown(include_no_act2=False)` | Five-regime Act II breakdown (`accelerating`, `linear`, `decelerating`, `stalled`, `reversal`, plus optional `no_act2`). |
| `to_csv(rows=None, *, path=None, columns=None)` | Export runs or any summary table to RFC-4180 CSV. |
| `to_latex_table(rows=None, *, view="leaderboard", caption=None, label=None, columns=None, booktabs=True)` | Export escaped booktabs LaTeX tables (`view` in `"leaderboard"`, `"scaling"`, `"regimes"`, `"runs"`). |
| `open_run(name_or_run, *, runs_dir=None)` | Open the corresponding `EriduRun` read-only SQLite handle. |

### `EriduRun` (Read-Only SQLite Journal Reader)

Opened via `with EriduRun.open("runs/<name>/run.sqlite") as run:` (or passing the run directory path). Opens SQLite in strict `?mode=ro` URI mode so archives are never modified.

| Method / Property | Purpose |
|---|---|
| `seats`, `n_agents`, `committed_days`, `seed`, `models_by_seat`, `rules_sha256`, `switches`, `final_score`, `compute_surplus`, `stopped`, `aborted_tries`, `model_pins` | Core journal metadata and integrity pins. |
| `wake_counts(days=None)`, `wake_fractions(days=None)`, `awake_seats_by_day(days=None)` | Exact committed Day 1..100 wake counts excluding aborted tries. |
| `total_wakes()`, `zero_wake_days()`, `max_zero_wake_streak()` | Wake amortization and autonomous sleep-streak statistics. |
| `daily_scores()`, `daily_wealth()` | Act I daily settlement score and wealth series from `day_committed`. |
| `policies(seat=None)`, `signals(seat=None)`, `policy_executions(seat=None, day_start=None, day_end=None, outcome=None)` | Compiled Day-100 E-10 AST policies, signals, and execution trace. |
| `messages(seat=None, day_start=None, day_end=None, broadcast=None)`, `board_posts(seat=None)` | Direct/broadcast message history and final public board posts. |
| `refusals(kind="all", seat=None, day_start=None, day_end=None)`, `refusal_summary(day_start=None, day_end=None)` | Manual `action_refused` and policy `policy_fired` refusals with rates and top reasons. |
| `act2_trajectory(machine_only_path=None)` | Load and classify sibling `machine_only.json` (`AfterlifeTrajectory` with `.multiple`, `.regime`, `.accel_ratio`, `.score_on(day)`, `.peak_score()`, `.doubling_days()`). |

## Verification

Run the test suite with either standard-library `unittest` or `pytest` from the `Eridu-e11` root:

```bash
python -m unittest docs/sdk/test_eridu_corpus_sdk.py -v
python -m pytest docs/sdk/test_eridu_corpus_sdk.py -v
```
