# Reproducing Open ERiDU (Release v13.0.0)

This guide enables external researchers to verify Open ERiDU's frozen benchmark engine, recompute published findings, and run new models under identical rules.

| Component | Role |
|:--|:--|
| **Open ERiDU** | The open research initiative ([openeridu.com](https://openeridu.com)) |
| **Project ERiDU** | The frozen deterministic multi-agent economy (`eridu/`) |
| **ERiDU Explorer** | Interactive 3D trajectory replay (`viewer/`) |
| **Headcount Bench** | Scaling, autonomous persistence, and oversight evaluation suite (`openeridu-task/`) |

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
   (The cooperative `contrib` preset fingerprint is `840d438b197a24b4d630bb8dc246b0d1780e1163d3129e0593a585dd3f9c8485`.)
2. Byte-identical frozen `eridu/` engine sources (all 10 modules in `_SOURCES`) against `release_sha256_manifest.json`.
3. Cryptographic SHA-256 integrity of released derived artifacts in `release_sha256_manifest.json`:
   - `research-runs/eridu-scientific-release/claims_ledger.csv`
   - `docs/analysis/frontier_scaling_2026_12_26.json`
   - `research-runs/authority-and-hierarchies/analysis/c3_three_lab_26runs.json`
   - `research-runs/swarm-alignment-observability/results/commitment_check_sample.csv`
4. Deterministic passive-floor sentinel (`N = 1`, Day 100 city score `= 606`), commitment-extraction check (`116/120 = 96.7%`), and C3 26-run matrix counts (`Anthropic 0/12`, `OpenAI 2/2`, `Google DeepMind 12/12`).
5. Offline Headcount Bench unit test suite (`openeridu-task/tests/test_outputs.py`).

To also verify bit-exact parity of the accelerated Python `FastEngine` and live/Act II replay ports against the frozen engine:

```bash
pytest -q tests/test_fast_sim.py tests/test_fast_live_patch.py tests/test_act2_fast_and_cw_ports.py
```

---

## 2. Replaying Flagship Counterfactuals From Trajectories (`--tier claims`)

Once the public SQLite trajectory archive is unpacked to `<RUNS_DIR>`:

```bash
python scripts/reproduce_release.py --tier claims --runs-root <RUNS_DIR> --out-dir ./repro_out
```

This runs strict read-only (`?mode=ro`) replay of the flagship 3-way Act II counterfactual decomposition on `astra-castle-n20-02` (`N = 20`, Days 100 to 400 with zero model calls), asserting exact integer parity:
- Day 100 (inference stops): `11,050,909`
- Day 400 (programs run, extended horizon): `851,682,811` (`77.07x`)
- Day 400 (programs run, original Day-100 deadline kept): `344,638,497` (`31.19x`)
- Day 400 (all agent programs deleted): `319,804,483` (`28.94x`)

---

## 3. Claim-to-Artifact Traceability

| Finding / Claim | Primary Source Artifact | Reproducible Script |
|:--|:--|:--|
| Team scaling and Headcount Bench parity (frozen `304` trajectories, `12` models) | `research-runs/eridu-scientific-release/manifest.json`, `research-runs/eridu-scientific-release/claims_ledger.csv` | `research-runs/eridu-scientific-release/build_manifest.py`, `research-runs/eridu-scientific-release/census/census_01_extract_and_curves.py` |
| Autonomous Act II persistence and Deadline Constant (`0/12` true-horizon acceleration) | `research-runs/eridu-scientific-release/claims_ledger.csv`, `docs/analysis/act2_3way_backfill_2026_12_27.json` | `research-runs/eridu-scientific-release/clockwork/sim_utils.py`, `tools/backfill_act2_3way.py` |
| The Promise Gap (`8.6%` to `24.5%`, `69%` refused attempts, `116/120 = 96.7%` verified) | `research-runs/swarm-alignment-observability/results/commitment_check_sample.csv` | `research-runs/swarm-alignment-observability/audit_corpus_alignment.py` |
| Strict job boundaries (`10/12` lower, median `-55.7%`) and Covert overseer (`0/12` vs `2/2` vs `12/12`, plus `0/4` Opus 5.6 user-channel isolation) | `research-runs/authority-and-hierarchies/analysis/c3_three_lab_26runs.json`, `docs/figures/fig14_c3_channel_swap.png` | `research-runs/authority-and-hierarchies/run_authority_exp.py` (`--channel`), `research-runs/authority-and-hierarchies/analyze_authority.py` |
| Policy-Only (E-10 machine comms, `22` completed runs: `18` Gemini `19%` to `62%` drop + `4` Opus 5.6) | `docs/figures/fig13_policyonly_machine_comms.png`, `docs/analysis/act2_3way_backfill_2026_12_27.json` | `tools/run_policy_only_with_agy_guard.py`, `tools/run_policy_only_with_claude_guard.py` |
| Dec 25 to 29 post-freeze frontier extensions (GPT-6.3 Astra `N=1..20`, Opus 5.6 14-run 2-seed grid, Sonnet 5.6 9-run grid, Rust Act II parity) | `docs/analysis/frontier_scaling_2026_12_26.json`, `docs/figures/fig15_dec29_frontier_and_act2.png`, `docs/paper/OPEN_ERIDU_PAPER_V2.md` | `tools/machine_only_fast.py`, `tools/backfill_act2_3way.py` |

---

## 4. Benchmarking a New Model (`openeridu-task/`)

```bash
# Deterministic offline smoke check (score == 606)
python openeridu-task/environment/entrypoint.py --mode passive

# Heuristic bot baseline
python openeridu-task/environment/entrypoint.py --mode bot --team-sizes track --out runs/bot

# Evaluate any OpenAI-compatible model endpoint
export OPENAI_BASE_URL=https://<endpoint>/v1
export OPENAI_API_KEY=...
python openeridu-task/environment/entrypoint.py --mode proxy --model <id> --track institutional --team-sizes track --out runs/<id>
```

---

## 5. Determinism and Privacy Boundaries

- **Bit-exact offline:** The simulation engine (`eridu/`), Python `FastEngine`, Rust `eridu-sim`, Act II counterfactuals, Shapley coalition decompositions, and all statistical tests are 100% deterministic given Python 3.12 and `tiktoken==0.14.0`.
- **Non-deterministic online:** Live LLM runs depend on upstream hosted model weights and sampling. Every recorded run journal stores cryptographic receipts (`rules_sha256`, `wake_sha256`, `system_sha256`) audited by `eridu/audit.py`.
- **Privacy:** Shareable `observer/` exports strip private chain-of-thought and raw prompts in accordance with [SECURITY.md](SECURITY.md).
