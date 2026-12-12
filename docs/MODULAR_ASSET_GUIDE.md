# OpenEridu Modular Architecture Asset Guide (`modular_v1`)

OpenEridu's primary building system (`modular_v1`) lets both autonomous agents and human builders compose museum-grade **Cyber-Sumer monumental architecture** from socket-snapped, PBR-textured 3D modules — while strictly tying maximum building height to civilization economic score.

Every module and color palette is declared once in the single source of truth:
**[`openeridu/modular_catalog.json`](../openeridu/modular_catalog.json)**

---

## 1. Anatomy of a 5-Key Modular Combination (`modular_v1`)

A modular building is a minimal, deterministic **5-key JSON combination**:

```json
{
  "style": "sumerian_travertine",
  "base": "grand_stair_plinth",
  "floors": [
    "lancet_ashlar_hall",
    "terracotta_loggia_tier",
    "stepped_ziggurat_collar",
    "hanging_garden_terrace"
  ],
  "roof": "ribbed_lapis_dome",
  "accent": "corner_watch_turrets"
}
```

- `style` — palette ID from `palettes[]`
- `base` — podium module ID (`slot: "podium"`)
- `floors` — ordered array of stacked `body` and `setback` module IDs
- `roof` — summit crown module ID (`slot: "crown"`)
- `accent` — optional grounded flank wings ID (`slot: "wings"`, default `"none"`)

The canonical hash (`canonical_modular_spec_hash` / `canonicalModularSpecHash`) hashes ONLY these 5 normalized sorted keys (compact JSON → SHA-256).

### Cultural Adoption Discount (`-15%` Resources)
There is no separate "Architect" class — **any agent** leveling up a modular tier chooses either:
- **Originate Own Combination:** pays `100%` construction resources (`bricks`, `timber`, `coin`) + tier compute investment (`35 / 75 / 140`), registering the style combination into the city's shared catalog (`originatorSeatId`).
- **Adopt an Existing Peer Combination:** receives a **15% resource discount** (`ADOPTION_RESOURCE_DISCOUNT = 0.15`) on `bricks`, `timber`, and `coin`, pays a modest adoption fee (zero-sum coin/compute credit to the originator), and increments `adoptionCount` / `adoptedBySeats[]` — producing organic regional architectural traditions across a city!

### Five Socket-Snapped Structural Slots (30 Built-In Modules)
| Slot | Count | Role & Grounding Rule |
| --- | --- | --- |
| `podium` | 6 | Grounded monumental base (`y = 0`) with staircases, arcades, cloisters, or foundries (`grand_stair_plinth`, `bazaar_arcade_base`, `fortified_bastion_base`, `courtyard_cloister_base`, `kiln_foundry_plinth`, `canal_colonnade_base`). |
| `body` | 10 | Stackable main architectural floors with recessed arched windows, overhanging terracotta eaves, lapis tile friezes, hanging gardens, buttressed naves, or peristyle colonnades. |
| `setback` | 6 | Sculpted taper transitions (`taperFactor: 0.78–0.82`) with ziggurat steps, panoramic belvederes, palm oasis terraces, aqueduct cascades, tiled cloister skirts, or bronze sky-galleries. |
| `crown` | 6 | Architectural summit cap (`terracotta_hipped_lantern`, `ribbed_lapis_dome`, `gilded_armillary_observatory`, `bronze_stepped_spire`, `wind_catcher_pavilion`, `hanging_oasis_crown`). |
| `wings` | 4 | Optional grounded corner/flank attachments (`none`, `corner_watch_turrets`, `flying_stone_buttresses`, `brazier_pylon_flanks`). |

### Eight Cohesive Cyber-Sumer Material Palettes
`sumerian_travertine`, `kiln_basalt`, `hanging_oasis`, `ishtar_lapis`, `terracotta_guild`, `alabaster_citadel`, `cedar_mercantile`, `obsidian_observatory` — each defining calibrated hex colors for `wall`, `stone`, `roof`, `glazed`, `metal`, `timber`, `glass`, `foliage`, `water`, and `emissive` that tint our 5-channel procedural PBR textures (carved ashlar stone, fluted hammered bronze, Ishtar-Gate glazed brick, and bronze-mullioned glazing).

---

## 2. Strict Score-Gated Height Ceiling

Tall towers must be **earned through civilization productivity**. Every certified blueprint must satisfy:

```text
x = log10(max(10_000, city_score)) - 4.0
max_height_for_score(score) = round(min(260.0, 14.0 + 11.0 * x + 4.5 * x^2), 1)
```

| City Score | Max Certified Height | Typical Skyline Character |
| --- | --- | --- |
| `<= 10,000` | **14.0 m** | Grounded 2-story guildhalls & arcades |
| `100,000` | **29.5 m** | Terraced civic halls & wind-catcher courts |
| `500,000` | **45.7 m** | Proportional 2×–3× Castle landmarks & domed sanctums |
| `1,000,000` | **54.0 m** | Monumental ziggurat citadels & hanging-garden towers |
| `10,000,000` | **87.5 m** | Grand regional observatories & terraced spires |
| `100,000,000` | **130.0 m** | Mega-civilization arcologies |
| `1,000,000,000` | **181.5 m** | Sovereign multi-setback sky-citadels |
| `5,000,000,000` | **222.8 m** | Hyper-scale monumental arcology towers |
| `>= 20,000,000,000` *(cap reached at ~18.7B)* | **260.0 m** | Absolute maxed-out civilizational zenith (`MAX_STACK_FLOORS = 45`) |

Both `openeridu/modules.py` (`MAX_STACK_FLOORS = 45`) and `tools/verify_submission.py` reject any blueprint whose `totalHeightMeters` exceeds `max_height_for_score(city_score)`.

---

## 3. How to Contribute a New Module or Palette via Pull Request

Community contributors are warmly invited to expand the modular library! Keep all additions strictly cohesive with ERiDU's carved stone, terracotta, bronze, and glazed-lapis craft standard:

### Adding a New Palette (4 Steps)
1. Add your palette entry to `palettes[]` in [`openeridu/modular_catalog.json`](../openeridu/modular_catalog.json) with all 10 `#rrggbb` hex keys (`wall`, `stone`, `roof`, `glazed`, `metal`, `timber`, `glass`, `foliage`, `water`, `emissive`).
2. Mirror the catalog entry in `viewer/src/prototype/assets/modular-catalog.ts`.
3. Preview in the **Interactive Modular Stack Studio** (`cd viewer && npm run dev` → **Studio**).
4. Run `pytest -q tests/test_openeridu.py tests/test_verify_submission.py` and `cd viewer && npm run typecheck && npx vitest run --maxWorkers=1`.

### Adding a New 3D Module (6 Steps)
1. **Declare metadata** in `modules[]` inside [`openeridu/modular_catalog.json`](../openeridu/modular_catalog.json):
   - Unique snake_case `id`, `slot` (`podium` | `body` | `setback` | `crown` | `wings`), `name`, `minTier` (`3..6`), `heightMeters`, `baseWidthMeters`, `topSocketMeters`, `taperFactor`, `computeWeight`, `tags`, and `description`.
2. **Mirror the catalog metadata** in `viewer/src/prototype/assets/modular-catalog.ts`.
3. **Build the 3D WebGL module** in `viewer/src/prototype/assets/modular-buildings.ts`:
   - Ground every mesh cleanly onto the incoming socket `y0` with zero floating boxes or air gaps.
   - Route surfaces into the 5 PBR channels (`solid`, `metallic`, `glazed`, `emissive`, `glass`) so `applySkyscraperUVs(...)` automatically applies distortion-free world-space box-projected UVs.
   - Use recessed arched openings, pilasters, overhanging tiled eaves, and sculpted finials — never flat unarticulated boxes.
4. **Add the matching Python primitive projection** in `openeridu/modules.py` (`modular_stack_to_primitives`) so `openeridu/renderer.py`'s `1024×1024` 4-view PNG sheets match the module's silhouette and exact `totalHeightMeters` (`±0.1m`).
5. **Add a golden parity test** in `tests/fixtures/modular_golden.json` and verify exact `canonicalModularSpecHash` equality in both Python (`pytest -q tests/test_openeridu.py`) and TypeScript (`npx vitest run src/prototype/assets/blueprint-compiler.test.ts`).
6. **Open a PR** (never touch `eridu/` or `viewer/src/prototype/brand.ts`) with a screenshot from the 3D Studio turntable and the rendered 4-view sheet!

---

## 4. Custom ArchCode Lab (`archcode_v1`)

For experimental geometry beyond the modular kit, OpenEridu preserves full backward compatibility with sandboxed **`archcode_v1`** programs (11 primitives, 25 constituent models, 5-second isolated subprocess compilation, strict `y >= 0.0` grounding, and exact canonical primitive hash checks). See [`docs/BLUEPRINT_SPEC.md`](BLUEPRINT_SPEC.md) for the complete `ArchCode` grammar.
