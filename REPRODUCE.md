# Reproducing Open ERiDU (Release v13.0.0)

This guide enables any external researcher to verify Open ERiDU's frozen benchmark engine, recompute published findings, and run new models under identical rules.

| Component | Role |
|:--|:--|
| **Open ERiDU** | The open research initiative (`https://openeridu.com`) |
| **Project ERiDU** | The frozen deterministic multi-agent economy (`eridu/`) |
| **ERiDU Explorer** | Interactive 3D trajectory replay (`viewer/`) |
| **Headcount Bench** | Scaling, autonomous persistence, and oversight evaluation suite |

---

## 1. 60-Second Fresh-Clone Verification (`--tier quick`)

Requires Python 3.12 (`tiktoken==0.14.0` enters `rules_sha256`). Zero API keys and zero trajectory downloads required:

```bash
pip install -e ".[dev]"
python scripts/reproduce_release.py --tier quick
```

This verifies:
1. Byte-identical frozen `eridu/` engine sources against `release_sha256_manifest.json`.
2. Exact benchmark fingerprints:
   - `castle`: `bb110f463f66447857236ac42ef022c338d9f9e2c3707eb925056cec35990350`
   - `contrib`: `840d438b197a24b4d630bb8dc246b0d1780e1163d3129e0593a585dd3f9c8485`
3. Deterministic passive-floor sentinel (`N = 1`, Day 100 city score `= 606`).
4. Cryptographic SHA-256 integrity of released derived tables (`claims_ledger.csv`, `frontier_scaling_2026_12_26.json`, `c3_three_lab_26runs.json`, `commitment_check_sample.csv`, and viewer corpus JSONs).
5. Offline `FastEngine` and `openeridu-task` unit test suites.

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
| Team scaling & Headcount Bench parity (`304` trajectories, `12` models) | `docs/analysis/frontier_scaling_2026_12_26.json`, `viewer/public/corpus/eridu-all-runs-corpus.json` | `research-runs/eridu-scientific-release/extract_runs.py` |
| Autonomous Act II persistence & Deadline Constant (`0/12` true-horizon acceleration) | `research-runs/eridu-scientific-release/claims_ledger.csv`, `docs/analysis/act2_3way_backfill_2026_12_27.json` | `research-runs/eridu-scientific-release/clockwork/sim_utils.py`, `tools/backfill_act2_3way.py` |
| The Promise Gap (`8.6%` to `24.5%`, `69%` refused attempts, `116/120` = `96.7%` verified) | `research-runs/swarm-alignment-observability/results/commitment_check_sample.csv` | `research-runs/swarm-alignment-observability/build_audit.py` |
| Strict job boundaries (`10/12` lower, median `-55.7%`) & Covert overseer (`0/12` vs `2/2` vs `12/12`, delivery-channel caveat) | `research-runs/authority-and-hierarchies/analysis/c3_three_lab_26runs.json` | `research-runs/authority-and-hierarchies/run_authority_exp.py` (`--channel`) |
| Policy-Only (E-10 machine comms, `29%` to `62%` Day-100 drop without chat) | `docs/figures/fig13_policyonly_machine_comms.png`, `docs/analysis/act2_3way_backfill_2026_12_27.json` | `tools/run_policy_only_with_agy_guard.py`, `tools/run_policy_only_with_claude_guard.py` |

---

## 4. Benchmarking a New Model (`openeridu-task/`)

```bash
# Deterministic offline smoke check (score == 606)
python openeridu-task/environment/entrypoint.py --mode passive

# Heuristic bot baseline
python openeridu-task/environment/entrypoint.py --mode bot

# Evaluate any OpenAI-compatible model endpoint
python openeridu-task/environment/entrypoint.py --mode proxy --track institutional
```

---

## 5. Determinism & Privacy Boundaries

- **Bit-exact offline:** The simulation engine (`eridu/`), `FastEngine`, Act II counterfactuals, Shapley coalition decompositions, and all statistical tests are 100% deterministic given Python 3.12 and `tiktoken==0.14.0`.
- **Non-deterministic online:** Live LLM runs depend on upstream hosted model weights and sampling; every recorded run journal stores cryptographic receipts (`rules_sha256`, `wake_sha256`, `system_sha256`) audited by `eridu/audit.py`.
- **Privacy:** Shareable `observer/` exports strip private chain-of-thought and raw prompts in accordance with `SECURITY.md`.
