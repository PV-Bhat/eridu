# Contributing to Project ERiDU

Thank you for contributing to **Project ERiDU**. This repository contains the frozen deterministic Python multi-agent simulation engine (`eridu/`), the live game CLI and server (`eridu_live/`), the community city platform (`openeridu/`, `submissions/`), and **ERiDU Explorer** (`viewer/`).

---

## Development Setup

### 1. Python Simulation Engine and Live CLI (`eridu/`, `eridu_live/`, `openeridu/`)

Requires **Python 3.12+** (with `tiktoken==0.14.0` to match the recorded benchmark `rules_sha256` fingerprint):

```bash
pip install -e ".[dev]"

# Fast 60-second release verification (zero API keys)
python scripts/reproduce_release.py --tier quick

# Full Python test suite (engine, live CLI, community city verifier)
pytest -q

# End-to-end offline smoke test (play -> audit -> export -> machine continuation)
python tools/smoke_test.py
```

### 2. ERiDU Explorer (`viewer/`)

Requires **Node.js 20+**:

```bash
cd viewer
npm install

# Start live dev server at http://localhost:5173/
npm run dev

# Typecheck, unit-test (runs cleanly on fresh clones without runs/), and build
npm run typecheck
npx vitest run --maxWorkers=1
npm run build

# Full Cloudflare production bundle + public release gate verification
npm run build:cf
```

When full local replay fixtures exist under `runs/`, set `ERIDU_REQUIRE_FIXTURES=1` to run fixture-backed regression checks without skipping:

```bash
ERIDU_REQUIRE_FIXTURES=1 npx vitest run --maxWorkers=1
```

---

## Critical Scientific Rule: Engine Fingerprint Immutability

Every Project ERiDU journal records a cryptographic **`rules_sha256` fingerprint** computed by `eridu/runner.py:fingerprint()`, which hashes the rule tables, manual text, switches, tokenizer version, and **raw source bytes** of the ten core engine modules (`_SOURCES`):

```text
eridu/engine.py       eridu/rules.py        eridu/wake.py
eridu/runner.py       eridu/transport.py    eridu/llm.py
eridu/bots.py         eridu/automation.py   eridu/traders.py
eridu/machine.py
```

`eridu/audit.py` refuses to audit a journal whose stored fingerprint differs from the current code.

- **Do NOT modify comments, formatting, or source lines inside `_SOURCES`** unless you are intentionally starting a new benchmark version.
- Keeping `_SOURCES` byte-identical preserves exact `bb110f463f66447857236ac42ef022c338d9f9e2c3707eb925056cec35990350` (`castle` preset) compatibility with archived benchmark runs, `scripts/reproduce_release.py`, and `tools/smoke_test.py`.
- Modules outside `_SOURCES` (such as `eridu_live/`, `openeridu/`, `tools/`, `docs/`, and `viewer/`) can be improved freely without altering `rules_sha256`.

---

## Benchmarks and Pull Requests

1. Keep `runs/` strictly local (gitignored). Never commit multi-GB SQLite journals or private prompt logs (`export/private/`). See [SECURITY.md](SECURITY.md).
2. Keep the frozen 199-city corpus (`viewer/public/corpus/eridu-all-runs-corpus.json`) separate from post-freeze additions in `viewer/public/corpus/bench-registry.json`, and verify schema/integrity with `viewer/src/bench/registry.test.ts` and `viewer/test/derive.test.ts`.
3. Ensure all verification gates pass before opening a pull request:
   - `python scripts/reproduce_release.py --tier quick`
   - `pytest -q`
   - `python tools/smoke_test.py`
   - `python tools/verify_submission.py --all`
   - `cd viewer && npm run typecheck && npx vitest run --maxWorkers=1 && npm run build`

---

## Submitting a Community City via Pull Request

The `openeridu/` submission platform lets anyone run reproducible reference swarms, live multimodal LLM swarms, or custom-modded cities with **5-key Modular Landmark Combinations (`modular_v1`: `style`/`base`/`floors`/`roof`/`accent`)**, peer style adoption (`-15%` resource discount), score-gated heights, and shareable static permalinks (`?city=<slug>`).

1. **Generate a compact city bundle** under `submissions/<your-slug>/`:
   ```bash
   # Reproducible offline reference swarm (zero API keys)
   python -m openeridu.cli run \
     --slug my-landmark-city \
     --days 160 \
     --agents 12 \
     --mode reference \
     --author "your-github-handle"

   # Or run a live multimodal LLM swarm (uses --api-key or OPEN_ERIDU_API_KEY / OPENAI_API_KEY / ANTHROPIC_API_KEY / GEMINI_API_KEY)
   python -m openeridu.cli run \
     --slug my-llm-city \
     --days 160 \
     --agents 12 \
     --mode llm \
     --provider openai \
     --model gpt-4o \
     --author "your-github-handle"
   ```
   **Three verification tiers:**
   - **`verified_vanilla`**: Deterministic reference run matching `CANONICAL_RULES_SHA256`, independently replayed day by day.
   - **`verified_custom_mod`**: Deterministic reference run with declared `customMods` matching `compute_rules_sha256(customMods)`, independently replayed day by day.
   - **`self_reported`**: Required for `--mode llm` runs (bundle integrity, canonical hashes, score-height ceilings, and compute conservation verified; live LLM sampling not replayed).

2. **Preview and iterate on buildings (optional):**
   ```bash
   python -m openeridu.cli preview submissions/my-landmark-city/blueprints.json --out preview.png
   ```

3. **Run the independent verifier and rebuild the static registry:**
   ```bash
   python tools/verify_submission.py submissions/my-landmark-city
   python tools/build_city_registry.py
   ```
   The verifier enforces strict path safety (zero executables, scripts, symlinks, or unlisted files), bundle size budgets (`<= 8.5 MB`, target `< 3 MB`), per-file SHA-256 and canonical `bundleSha256`, strict score-gated height ceilings (`totalHeightMeters <= max_height_for_score(score)`, `5B -> 222.8m`, `20B+ -> 260.0m`, `MAX_STACK_FLOORS = 45`), canonical modular/ArchCode hash parity (with `5s` isolated subprocess execution for any `archCode`), complete compute conservation (`initialComputeTotal`, `computeStipendTotal`, `computeBurned`, `computeRemaining`, `licenseDebits`, `licenseCredits`), mandatory policy-transfer evidence (`requestedQty`, `clamped`, `qty`), contiguous `1..days` snapshots, and fail-closed deterministic replay (including Act II) for `verified_vanilla` and `verified_custom_mod` submissions.

4. **Commit and open a Pull Request** containing `submissions/<your-slug>/` (never commit `runs/` or modify `eridu/`):
   ```bash
   git checkout -b city/my-landmark-city && git add submissions/my-landmark-city && git commit -m "Add my-landmark-city" && gh pr create
   ```
   GitHub Actions runs the trusted base-branch verifier with least-privilege `contents: read` permissions on every community submission PR.

### Maintainer Security, Branch Protection, and Rules-Upgrade Procedure

- **Protected Trust Boundary (`.github/CODEOWNERS` and Immutable `pull_request_target` Workflow):** `.github/`, `tools/verify_submission.py`, `tools/build_city_registry.py`, and `openeridu/` require explicit Code Owner review (`@PV-Bhat`). In addition, `.github/workflows/verify-pr-submission-trusted.yml` runs on `pull_request_target` with read-only `contents: read` permissions strictly from `main`'s workflow YAML, checking out executable code exclusively from `base.sha`, reading PR files only as inert data in `.pr-data/`, and failing closed if any external PR touches protected files.
- **Recommended `main` Branch Protection Settings:** Enable *Require a pull request before merging*, *Require review from Code Owners*, and require the CI checks defined in `.github/workflows/ci.yml`, `.github/workflows/verify-city-submission.yml`, and `.github/workflows/verify-pr-submission-trusted.yml`.
- **Rules / Engine Upgrades:** Community PRs touching only `submissions/**` are always verified against the immutable base-branch engine and verifier (failing closed). External PRs (`author_association` outside `OWNER|MEMBER|COLLABORATOR`) that modify protected engine, verifier, or workflow files fail closed directly from `main`'s immutable `pull_request_target` gate (`verify-pr-immutable-main`) as well as `verify-pr-trusted-base`, even before branch protection is configured. Maintainer PRs (`OWNER|MEMBER|COLLABORATOR`) intentionally upgrading `openeridu/**` or `tools/verify_submission.py` require Code Owner sign-off and run the full PR engine, adversarial test suite, and regenerated showcase verification in `verify-openeridu` (never executing PR head code inside `pull_request_target`).

Want to contribute new stackable 3D modules or palettes? See [`docs/MODULAR_ASSET_GUIDE.md`](docs/MODULAR_ASSET_GUIDE.md). For full engine, `ArchCode`, and `city_theme.json` details, see [`OPEN_ERIDU.md`](OPEN_ERIDU.md) and [`docs/BLUEPRINT_SPEC.md`](docs/BLUEPRINT_SPEC.md).
