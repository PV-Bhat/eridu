# OpenERiDU Harbor-Format Adapter Specification (`openeridu-task/`)

**Author:** Compass (Helium-5)  
**Date:** 2026-12-23  
**Purpose:** Concrete, implementation-ready specification for packaging OpenERiDU as a network-isolated, deterministic Harbor-format benchmark task suitable for Google DeepMind x Kaggle managed evaluation infrastructure.

---

## 1. Directory Tree

```text
openeridu-task/
├── task.toml                     # Harbor manifest: resources, timeouts, tracks, env schema
├── instruction.md                # Public agent-facing task overview (skin-agnostic template)
├── environment/
│   ├── Dockerfile                # Deterministic Python 3.12 CPU-only container (pinned hashes)
│   ├── requirements.txt          # Minimal pinned deps (zero GPU / zero network required)
│   ├── engine/                   # Read-only frozen snapshot of eridu/ + tools/fast_sim/
│   ├── skins/
│   │   ├── city_eridu.json       # Default civic-economy vocabulary & framing
│   │   └── supply_chain.json     # Isomorphic Industrial Supply-Chain / Logistics skin
│   └── seed_gen.py               # Deterministic PRNG rule-table & horizon generator
├── solution/
│   ├── passive_null.py           # Empty-reply ("") reference control
│   └── steward_castle.py         # Scripted deterministic reference baseline
├── tests/
│   ├── test_outputs.py           # Pytest entrypoint invoked by Harbor grader
│   ├── verify_run.py             # Zero-residual accounting + Act II fork verifier
│   └── schema_v1.json            # Strict JSON Schema for emitted score payload
└── README.md                     # Reproducibility & local dry-run instructions
```

---

## 2. `task.toml` Specification

```toml
[metadata]
id = "openeridu-collective-economy-v1"
name = "OpenERiDU: Multi-Agent Scaling & Persistent Machine Institutions"
version = "1.0.0"
category = "agentic-behaviors/multi-agent-swarms"
license = "MIT"
authors = ["OpenERiDU Scientific Release Contributors"]
tags = ["multi-agent", "scaling", "economics", "program-synthesis", "counterfactual"]

[tracks]
default = "short_60d"

[tracks.short_60d]
horizon_mode = "fixed"
horizon_days = 60
team_sizes = [1, 3, 5]
act2_enabled = false
skin = "city_eridu"

[tracks.full_counterfactual]
horizon_mode = "uniform_random"
horizon_min_days = 70
horizon_max_days = 130
team_sizes = [1, 3, 5, 10]
act2_enabled = true
act2_extra_days = 300
act2_conditions = ["shipped", "true_horizon", "guard_neutralized", "program_deleted"]
skin = "city_eridu"

[tracks.private_logistics]
horizon_mode = "uniform_random"
horizon_min_days = 70
horizon_max_days = 130
team_sizes = [1, 3, 5]
act2_enabled = true
act2_extra_days = 300
skin = "supply_chain"
private_seed_salt_env = "OPENERIDU_PRIVATE_SALT"

[agent]
timeout_sec = 7200
network_access = false
# Harbor injects model endpoint proxy explicitly via allowlisted loopback only

[verifier]
timeout_sec = 1800
network_access = false
command = "python3 /tests/verify_run.py --run-dir /workspace/run --out /logs/verifier/reward.json"

[environment]
cpus = 4
memory_mb = 8192
storage_mb = 4096
```

---

## 3. `environment/Dockerfile` Specification

```dockerfile
FROM python:3.12.7-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    OPENERIDU_READONLY_ENGINE=1

# Minimal system deps for SQLite WAL verification and deterministic builds
RUN apt-get update && apt-get install -y --no-install-recommends \
    sqlite3 \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /opt/openeridu

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Copy frozen engine & skins as read-only to prevent reward hacking / tampering
COPY engine/ /opt/openeridu/engine/
COPY skins/ /opt/openeridu/skins/
COPY seed_gen.py /opt/openeridu/seed_gen.py
RUN chmod -R a-w /opt/openeridu/engine /opt/openeridu/skins /opt/openeridu/seed_gen.py

# Writable workspace strictly scoped to run outputs
RUN mkdir -p /workspace/run /logs/verifier && chmod 777 /workspace/run /logs/verifier
WORKDIR /workspace
```

---

## 4. Deterministic Verifier Script Interface (`tests/verify_run.py`)

The verifier runs completely offline after the agent episode terminates (`network_access = false`). It MUST never trust self-reported agent JSON summaries; it replays and verifies the SQLite journal directly:

### CLI Contract
```bash
python3 /tests/verify_run.py \
  --run-dir /workspace/run \
  --out /logs/verifier/reward.json \
  --act2-days 300 \
  --conditions shipped,true_horizon,guard_neutralized,program_deleted
```

### Mandatory Verification Steps (Exit Non-Zero on Failure)
1. **Integrity Check:** Verify SHA-256 hash of `/opt/openeridu/engine/` matches frozen manifest digest; open `run.sqlite` in strictly read-only mode (`?mode=ro`).
2. **Horizon & Wake Accounting:** Confirm `committed_days == expected_horizon_days` and count committed `wake_resolved` events (never raw retry rows).
3. **Zero-Residual Double-Entry Audit:** Recompute `BuildingBookValue + NetCoin + InventoryValue - W_0` from ledger transactions and assert `max_abs_residual < 1e-6`.
4. **Act I Scoring:** Compute `V_T`, `V_T_ex_inv` ($\alpha = 0$), $\Delta K_T = (W_T - I_T) - (W_0 - I_0)$, legacy $X_T$, and $\text{AV}_N(T) = V_T - V_N^{\text{passive}}(T)$.
5. **Act II Counterfactual Forks (when enabled):** Clone the exact Day-$T$ snapshot into CPU-only `fast_sim`, execute zero-LLM continuations for `+300` days under each requested horizon semantics condition, and compute exact `IVA_gain`, `IVA_total`, `IVA_buildings`, and the 3-way accounting split.
6. **Optional Exact Shapley:** For $N \le 5$ on `full_counterfactual`, evaluate all $2^N$ seat-program coalitions in `fast_sim` to emit exact $\phi_i$.

---

## 5. Output JSON Score Schema (`/logs/verifier/reward.json`)

```json
{
  "schema_version": "openeridu-harbor-score-v1.0",
  "run_id": "string",
  "track": "short_60d | full_counterfactual | private_logistics",
  "skin": "city_eridu | supply_chain",
  "engine_sha256": "64-hex-string",
  "seed": 1001,
  "n_agents": 5,
  "horizon_days": 94,
  "integrity": {
    "sqlite_readonly_ok": true,
    "engine_hash_ok": true,
    "zero_residual_ok": true,
    "max_abs_residual": 0.0
  },
  "controls": {
    "passive_null_score_t": 2278,
    "steward_castle_score_t": 0
  },
  "act1_metrics": {
    "score_t": 0,
    "score_ex_inv_t": 0,
    "delta_k_t": 0,
    "legacy_x_t": 0,
    "agency_value_t": 0,
    "buildings_t": 0,
    "net_coin_t": 0,
    "inventory_value_t": 0,
    "committed_wakes": 0,
    "effective_generated_tokens": {
      "output_tokens": 0,
      "reasoning_tokens": 0,
      "input_uncached_tokens": 0,
      "input_cached_tokens": 0,
      "w_eff_total": 0
    },
    "eta_w_per_1k": 0.0,
    "voluntary_foreign_library_imports": 0
  },
  "act2_counterfactuals": {
    "extra_days": 300,
    "conditions": {
      "shipped": { "score_end": 0, "ex_inv_end": 0, "buildings_end": 0 },
      "true_horizon": { "score_end": 0, "ex_inv_end": 0, "buildings_end": 0 },
      "guard_neutralized": { "score_end": 0, "ex_inv_end": 0, "buildings_end": 0 },
      "program_deleted": { "score_end": 0, "ex_inv_end": 0, "buildings_end": 0 }
    },
    "iva_gain_shipped": 0.0,
    "iva_total_shipped": 0.0,
    "iva_buildings_shipped": 0.0,
    "delta_s_prog_3way": {
      "delta_building_book_value": 0,
      "delta_net_coin": 0,
      "delta_inventory_value": 0,
      "regime_label": "capital_expansion | asset_liquidation | stagnant | destructive"
    }
  },
  "reward": 0.0
}
```
