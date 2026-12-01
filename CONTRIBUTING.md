# Contributing to Project ERiDU

Thank you for your interest in contributing to **Project ERiDU**! This repository contains both the deterministic Python multi-agent simulation engine (`eridu/`) and the interactive 3D Civilization Observatory (`viewer/`).

---

## Development Setup

### 1. Python Simulation Engine (`eridu/`)

Requires **Python 3.11+**:

```bash
pip install -e ".[dev]"

# Run the full Python simulation test suite (excludes frozen reference/)
pytest -q

# Run the fast zero-API-key end-to-end smoke test (play -> audit -> export -> machine_only)
python tools/smoke_test.py
```

### 2. 3D Civilization Observatory (`viewer/`)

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
```

When full local replay fixtures exist under `runs/`, set `ERIDU_REQUIRE_FIXTURES=1` to run the full fixture-backed regression checks without skipping:

```bash
ERIDU_REQUIRE_FIXTURES=1 npx vitest run --maxWorkers=1
```

---

## Critical Scientific Rule: Engine Fingerprint Immutability

Every ERiDU journal records a cryptographic **`rules_sha256` fingerprint** computed by `eridu/runner.py:fingerprint()`, which hashes the rule tables, manual text, switches, tokenizer version, and **raw source bytes** of the ten core engine modules (`_SOURCES`):

```
eridu/engine.py       eridu/rules.py        eridu/wake.py
eridu/runner.py       eridu/transport.py    eridu/llm.py
eridu/bots.py         eridu/automation.py   eridu/traders.py
eridu/machine.py
```

`eridu/audit.py` refuses to audit a journal whose stored fingerprint differs from the current code.

- **Do NOT modify comments, formatting, or legacy `E10:`/`E11:` tags inside `_SOURCES`** unless you are intentionally starting a new benchmark version!
- Keeping `_SOURCES` byte-identical preserves exact `bb110f463f66447857236ac42ef022c338d9f9e2c3707eb925056cec35990350` (`v11.1` `castle` preset) compatibility with archived benchmark runs and `tools/smoke_test.py`.
- Modules outside `_SOURCES` (such as `eridu/extend.py`, `eridu/observer.py`, `tools/`, `docs/`, and `viewer/`) can be improved freely without altering `rules_sha256`.

---

## Benchmarks & Pull Requests

1. Keep `runs/` strictly local (gitignored) — never commit multi-GB SQLite journals or private prompt logs (`export/private/`).
2. If you publish new benchmark results, update `docs/eridu-v11-corpus.json` deterministically using the canonical `fullSeriesSha256` format verified by `viewer/test/derive.test.ts`.
3. Ensure all CI gates pass before opening a pull request:
   - `pytest -q`
   - `python tools/smoke_test.py`
   - `cd viewer && npm run typecheck && npx vitest run --maxWorkers=1 && npm run build`
