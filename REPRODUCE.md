# Reproducing Project ERiDU (Release v13.0.0)

This guide enables external researchers to verify Project ERiDU's frozen benchmark engine, check the cryptographic integrity of the public corpus and registry shipped with ERiDU Explorer, and run offline control benchmarks under identical rules.

| Component | Role |
|:--|:--|
| **Open ERiDU** | The open research initiative ([openeridu.com](https://openeridu.com)) |
| **Project ERiDU** | The frozen deterministic multi-agent economy (`eridu/`) and live CLI (`eridu_live/`) |
| **ERiDU Explorer** | Interactive 3D trajectory replay and benchmark portal (`viewer/`) |
| **Headcount Bench** | Scaling, autonomous persistence, and oversight evaluation suite |

---

## 1. 60-Second Fresh-Clone Verification (`--tier quick`)

Requires Python 3.12 (`tiktoken==0.14.0` enters `rules_sha256`). Zero API keys and zero trajectory downloads required:

```bash
pip install -e ".[dev]"
python scripts/reproduce_release.py --tier quick
```

This verifies:
1. Exact `castle` preset benchmark fingerprint:
   `bb110f463f66447857236ac42ef022c338d9f9e2c3707eb925056cec35990350`
2. Byte-identical frozen `eridu/` engine sources (all 10 modules in `_SOURCES`) against `release_sha256_manifest.json`.
3. Cryptographic SHA-256 integrity of the committed public viewer corpus artifacts:
   - `viewer/public/corpus/eridu-all-runs-corpus.json` (199-city frozen corpus)
   - `viewer/public/corpus/bench-registry.json` (294-run public registry)
4. Deterministic passive-floor sentinel (`N = 1`, Day 100 city score `= 606`).

---

## 2. Offline Engine, Smoke Test, and Live Demo Checks

Run the full Python test suite, offline end-to-end smoke test (play, audit, export, and Act II machine continuation), and community submission verifier with zero API keys:

```bash
pytest -q
python tools/smoke_test.py
python tools/verify_submission.py --all
```

To run matched deterministic control bots (`Steward` vs `StewardMachine`) without a model key:

```bash
python tools/city_benchmark.py --seeds 11 19 --agents 3 --days 10 --out research-runs/paired
```

To launch an interactive offline demo settlement via the live CLI:

```bash
eridu play --demo
```

---

## 3. Verifying the ERiDU Explorer Build (`viewer/`)

Requires Node.js 20+:

```bash
cd viewer
npm install
npm run typecheck
npx vitest run --maxWorkers=1
npm run build
```

For the full production release bundle and pack/afterlife/opening-packet integrity gate:

```bash
npm run build:cf
```

---

## 4. Full Paper Counterfactuals and Headcount Bench Harness

The full 3-way Act II counterfactual replay suite (`--tier claims`), paper analysis scripts (`research-runs/eridu-scientific-release/`, `research-runs/swarm-alignment-observability/`, `research-runs/authority-and-hierarchies/`), and the standalone **Headcount Bench** Harbor adapter (`openeridu-task/`) live in the **Open ERiDU Research Workspace** on the `main` branch (`REPRODUCE.md` on `main`).

Once the public SQLite trajectory archive is unpacked locally, running `--tier claims` on the research workspace verifies exact integer parity on the flagship 3-way Act II decomposition of `astra-castle-n20-02` (`N = 20`, Days 100 to 400 with zero model calls):

- Day 100 (inference stops): `11,050,909`
- Day 400 (programs run, extended horizon): `851,682,811` (`77.07x`)
- Day 400 (programs run, original Day-100 deadline kept): `344,638,497` (`31.19x`)
- Day 400 (all agent programs deleted): `319,804,483` (`28.94x`)

---

## 5. Determinism and Privacy Boundaries

- **Bit-exact offline:** The simulation engine (`eridu/`), Act II machine continuations, and deterministic bot controls are 100% reproducible given Python 3.12 and `tiktoken==0.14.0`.
- **Non-deterministic online:** Live LLM runs depend on upstream hosted model weights and sampling. Every recorded run journal stores cryptographic receipts (`rules_sha256`, `wake_sha256`, `system_sha256`) audited by `eridu/audit.py`.
- **Privacy:** Shareable `observer/` exports and packed `.epack` replays strip private chain-of-thought and raw prompts in accordance with [SECURITY.md](SECURITY.md).
