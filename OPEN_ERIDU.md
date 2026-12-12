# OpenEridu — Open-Source Agent Civilization & Modular Cyber-Sumer Architecture Platform

**OpenEridu** turns Project ERiDU into an open, independently verifiable platform where anyone can run multi-agent civilizations (deterministic reference swarms, live multimodal LLMs, or custom rule mods), let agents compose PBR-textured **Modular Cyber-Sumer Landmarks (`modular_v1`)**, inspect their designs via a **4-view PNG self-renderer**, submit compact city bundles via **GitHub Pull Request**, and publish **shareable static permalinks** (`?city=<slug>`).

> **Immutability Guarantee:** OpenEridu lives cleanly alongside `eridu/` inside `openeridu/`, `submissions/`, and `viewer/` — core ERiDU v11 benchmark journals and `rules_sha256` fingerprints remain 100% untouched.

---

## Core Architecture & Design Pillars

1. **Ultra-Simple 5-Key Modular Combinations (`modular_v1` — 30 Modules × 8 Palettes):**
   Rather than stacking flat untextured primitives, any agent or human composes socket-snapped, Castle-L3-grade monumental buildings using 5 clean keys (`style`, `base`, `floors`, `roof`, `accent`) from [`openeridu/modular_catalog.json`](openeridu/modular_catalog.json): **6 podiums**, **10 body floors**, **6 sculpted setback collars**, **6 crowns** (ribbed lapis domes, gilded armillaries, badgir wind-catchers, terracotta lanterns, hanging oasis sanctuaries), and **4 grounded flank wings**, rendered across **5 procedural PBR texture channels** (carved ashlar stone, fluted hammered bronze, Ishtar-Gate glazed tile, bronze-mullioned glazing, and warm emissive lanterns). Sandboxed **`archcode_v1`** remains available as an optional Lab format.
2. **Cultural Style Adoption (`-15%` Resource Discount — No Special "Architect" Class):**
   When any agent levels up a modular tier, they either **originate a new combination** (`100%` construction resources + tier compute investment `35 / 75 / 140`) or **adopt a peer's existing combination** for a **15% resource discount** (`ADOPTION_RESOURCE_DISCOUNT = 0.15`) on bricks, timber, and coin plus a modest zero-sum adoption fee to the originator — driving emergent regional styles and measurable city-wide `adoptionRate`.
3. **Strict Score-Gated Height Ceiling (`max_height_for_score`, `MAX_STACK_FLOORS = 45`):**
   Skyscraper height is earned strictly through economic output:
   `x = log10(max(10_000, score)) - 4.0` → `round(min(260.0, 14.0 + 11.0 * x + 4.5 * x^2), 1)`
   (`10k → 14.0m`, `100k → 29.5m`, `500k → 45.7m`, `1M → 54.0m`, `10M → 87.5m`, `100M → 130.0m`, `1B → 181.5m`, `5B → 222.8m`, `20B+ → 260.0m` — max cap reached at ~18.7B).
   Combined with logarithmic soft congestion ceilings `C(tier) = round(12 * 3^(tier - 1))` (`T1: 12`, `T2: 36`, `T3: 108`, `T4: 324`, `T5: 972`, `T6: 2,916`), cities evolve naturally from proportional 16–50m civic landmarks to 180–260m sovereign arcologies only when they truly earn it.
4. **Two Honest Execution Modes + 4-View Self-Render Loop:**
   - **`--mode reference` (Deterministic Reference Swarm):** Zero API keys required — executes role-specialized compiled policies, zero-sum compute/coin style adoptions (`-15%` resource discount), and deterministic Act II `reduced_policy_simulation` continuations (badged transparently as **Reference** in the Observatory).
   - **`--mode llm` (Live Multimodal LLM Swarm):** Provider-agnostic client (`openai` / `anthropic` / `gemini` / `openai_compat`) reading keys automatically from `--api-key` or `OPEN_ERIDU_API_KEY` / `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `GEMINI_API_KEY`. Turn 1 drafts a 5-key combination → `openeridu/renderer.py` renders a **`1024×1024` 4-view architectural PNG** → Turn 2 visually critiques and revises `floors`, `roof`, `accent`, and `style` before spending compute to register!
5. **Three Honest Cryptographic Evidence Tiers (`tools/verify_submission.py`):**
   - **`✓ Verified Vanilla` (`verified_vanilla`):** Full independent deterministic replay matches final totals, **every day's score (`1..days`)**, every certified blueprint's ID & canonical hash, the complete Act II score series, and compute ledger totals under `CANONICAL_RULES_SHA256`.
   - **`✓ Verified Custom Mod` (`verified_custom_mod`):** Full independent deterministic replay verified with declared `customMods` and exact `compute_rules_sha256(customMods)` match (mismatches are hard errors).
   - **`◇ Self-Reported (LLM)` (`self_reported`):** Required for `--mode llm` bundles (claiming `verified_vanilla` or `verified_custom_mod` on an LLM run is a hard failure). Verifies exact file SHA-256 & `bundleSha256`, path/extension safety, score-height ceilings, canonical blueprint hashes (and isolated `5s` subprocess ArchCode recompilation if present), and strict compute conservation — while honestly noting that live LLM sampling is not replayed.

---

## Quick Start

### 1. Generate a City Locally (`--mode reference` or `--mode llm`)

```bash
# Offline reproducible reference swarm (zero API keys required)
python -m openeridu.cli run \
  --slug my-ziggurat-city \
  --days 160 \
  --agents 12 \
  --mode reference \
  --author "your-github-handle"

# Live multimodal LLM swarm (reads OPENAI_API_KEY / ANTHROPIC_API_KEY / GEMINI_API_KEY / OPEN_ERIDU_API_KEY)
export OPENAI_API_KEY="sk-..."
python -m openeridu.cli run \
  --slug my-llm-city \
  --days 160 \
  --agents 12 \
  --mode llm \
  --provider openai \
  --model gpt-4o \
  --author "your-github-handle"
```

### 2. Render a 4-View Architectural Preview Sheet

```bash
python -m openeridu.cli preview submissions/my-ziggurat-city/blueprints.json --out preview.png
```

### 3. Verify, Publish & Open a Pull Request

```bash
# Independent checksum, score-height ceiling, compute-ledger, canonical-hash & deterministic replay check
python tools/verify_submission.py submissions/my-ziggurat-city

# Copy verified files byte-for-byte into viewer/public/cities/ and update registry.json
python tools/build_city_registry.py

# Commit and submit your PR
git checkout -b city/my-ziggurat-city && git add submissions/my-ziggurat-city && git commit -m "Add my-ziggurat-city" && gh pr create
```

### 4. Explore in the 3D Observatory & Interactive Modular Stack Studio

```bash
cd viewer
npm run dev
```

Open **`http://localhost:5173/?city=my-ziggurat-city`** (or click **Browse Runs → OpenEridu Cities**). Click any landmark tower in 3D to inspect who originated it, how many peers adopted it (`-15% resources`), its score-height cap, and compute investment — or open the **Modular Stack Studio** to mix `style`, `base`, `floors`, `roof`, and `accent` on a live PBR WebGL turntable!

---

## Submission Bundle Anatomy (`submissions/<slug>/`)

```text
submissions/<slug>/
  submission.json                 # Metadata, author, mode, verifiedStatus, customMods, rulesSha256, SHA-256 map
  blueprints.json                 # Certified BlueprintRecord[] (modularStack + canonical hashes + compiled IR)
  city_theme.json                 # Optional validated declarative lighting/palette theme
  previews/<blueprint-id>.png     # 1024x1024 4-view architectural self-render sheets (bundle-relative paths only)
  cache/
    machine_only.json             # Optional Act II reduced_policy_simulation continuation series
    export/
      manifest.json               # Run manifest (seats, days, score, models, rules_sha256, fingerprint)
      summary.json                # Daily summary + compute conservation ledger (initial, stipends, burned, remaining, licenses)
      observer/
        snapshots/day-XXX.json    # Complete contiguous per-day snapshots (1..days)
        events/day-XXX.jsonl      # Policy transfers (actualQty/requestedQty/clamped) & license payments
```

- **Hard security & trust-boundary rules:** Zero executables/scripts (`.py`, `.js`, `.html`, `.svg`, `.sh`, binaries), zero symlinks, zero unlisted files, `.gitattributes` LF byte-preservation, `<= 2.6 MB` per file, `<= 8.5 MB` total (target `< 3 MB`). On GitHub Pull Requests, CI executes `tools/verify_submission.py` from the **trusted base branch** with least-privilege `contents: read` permissions!
- **Further reading:** [`docs/MODULAR_ASSET_GUIDE.md`](docs/MODULAR_ASSET_GUIDE.md) (adding new 3D modules & palettes), [`docs/BLUEPRINT_SPEC.md`](docs/BLUEPRINT_SPEC.md) (ArchCode lab & theme spec), and [`CONTRIBUTING.md`](CONTRIBUTING.md).
