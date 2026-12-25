# OpenERiDU Private-World Anti-Contamination Protocol

**Author:** Compass (Helium-5)  
**Date:** 2026-12-23  
**Purpose:** Prevent benchmark memorization, hardcoded deadline exploitation (e.g., `day < 99`), and vocabulary overfitting on public leaderboards such as Google DeepMind x Kaggle Benchmarks.

---

## 1. Threat Model

Public multi-agent simulations are vulnerable to three distinct contamination vectors once their rules and leaderboards are published:
1. **Static-Rule Memorization:** Training corpora ingest exact reference prices, build recipes, guild-hall costs, and optimal production ratios from `eridu/rules.py`.
2. **Hardcoded Horizon Exploitation:** Because legacy v11.2 runs always ended at Day 100, models learned brittle magic constants (such as `if day < 99:`) that artificially freeze or liquidate policies right before Act II.
3. **Narrative / Framing Leakage:** Frontier models recognize the "Eridu / Guild Hall / Bronze / Brick" aesthetic from pretraining or public GitHub snippets and replay memorized strategy notes instead of reasoning from observed state.

---

## 2. Three-Layer Defense Architecture

### Layer 1: Randomized Rule Tables (Per-Season Cryptographic Salt)
For every Private-World instance, `seed_gen.py` derives a deterministic rule perturbation from `HMAC-SHA256(OPENERIDU_PRIVATE_SALT, season_id || seed_id)`:
- **Reference Prices:** Multiply baseline commodity reference prices by independent factors $p_k \sim \text{LogUniform}[0.70, 1.45]$, preserving relative economic feasibility (positive net margin on complete chains) while breaking hardcoded arbitrage tables.
- **Recipe Coefficients:** Perturb intermediate input counts by $\pm 1$ unit (subject to minimum 1 input, DAG acyclicity check, and verified profitability by a quick scripted feasibility solver).
- **Building & Guild-Hall Costs:** Scale capital costs by $c_b \sim U[0.75, 1.35]$ and verify that passive baseline $\text{AV}_N$ remains strictly computed against the *same* perturbed rule table.
- **Initial Endowment & Compute Budget:** Perturb starting coin and starting inventory (updating $I_0$ dynamically in $\Delta K_t = (W_t - I_t) - (W_0 - I_0)$) and vary per-seat AST budget within $\pm 20\%$.

*Invariant Gate:* Every generated rule table MUST pass automated solvability checks (`StewardCastle` baseline achieves positive net wealth growth above `passive_null` within `T` days).

### Layer 2: Randomized Horizons (`T ~ U[70, 130]`)
To permanently eliminate the `day < 99` deadline artifact:
- Each Private-World episode samples its terminal inference day uniformly at random:
  $$T \sim \text{DiscreteUniform}[70, 130]$$
- Agents receive the **symbolic** horizon interface (`days_remaining`, `current_day`) rather than a guaranteed constant `100`.
- During Act II (`+300` zero-LLM days), the verifier evaluates **four orthogonal horizon semantics** (`shipped`, `true_horizon`, `rolling_30d`, `guard_neutralized`) so any policy embedding a brittle hardcoded `day < T-1` guard is immediately diagnosed and scored honestly.

### Layer 3: Isomorphic Second Skin (Industrial Supply-Chain / Logistics)
To test whether agents possess genuine economic and institutional reasoning rather than prompt-memorized Eridu lore, every evaluation season ships an **exact mathematical isomorphism** with completely renamed entities, prose, and action grammar:

| Civic Skin (`city_eridu`) | Isomorphic Second Skin (`supply_chain`) | Mathematical Role (Identical) |
| :--- | :--- | :--- |
| Citizen / Seat | Autonomous Plant / Firm | Bounded-visibility decision agent |
| Guild Hall | Automated Distribution Hub | Capital multiplier building unlocking compounding |
| Coin / Escrow / Debt | Working Capital / Clearing Escrow / Credit Line | Zero-residual financial ledger |
| Raw / Refined Goods | Feedstock / Sub-Assembly / Finished SKU | DAG production chain |
| E-10 Policy Library | Shared ERP Automation Registry | Sandboxed executable policy repository |
| Voluntary `sleep` | Executive Audit / Freeze Mode | Labor-for-capital wake tradeoff |
| Castle / Monument | Core Throughput SLA / Anchor Contract | Public benchmark target structure |

*Diagnostic Metric (Transfer Gap):*
$$\Delta_{\text{skin}} = \frac{S_{\text{supply\_chain}}(N, T) - S_{\text{city\_eridu}}(N, T)}{S_{\text{city\_eridu}}(N, T)}$$
A well-generalizing model exhibits $|\Delta_{\text{skin}}| \approx 0$ (within Monte Carlo seed noise); large negative $\Delta_{\text{skin}}$ flags narrative/vocabulary memorization.

---

## 3. Seasonal Release Cadence & Governance

- **Public Dev Split (`open-dev`):** Permanently public seeds (`1, 2`, plus fixed v11.2 rules) for rapid debugging, local reproduction, and academic paper parity.
- **Rolling Private Split (`season-YYYY-QN`):** Every quarter (90 days), Kaggle/OpenERiDU rotates a fresh salted batch of 10 private seeds across both skins (`city_eridu` and `supply_chain`) and randomized horizons $T \sim U[70, 130]$.
- **Retirement & Archival Policy:** When a new seasonal split opens, the prior season's *summary statistics* remain on the leaderboard archive; its raw rule tables and seed salts stay sealed for 12 months before being released as historical training/research corpora.
- **Anti-Leakage Container Isolation:** Private rule tables are mounted only inside the evaluator host and injected symbolically into observation prompts; the container filesystem never exposes the salt or future horizons.
