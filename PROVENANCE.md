# Provenance

Eridu starts from code written for Agent-Market, the owner's earlier private project, at commit `c2bbee7` (its branch `claude/v9`).

## Ported, now Eridu code

| Eridu file | From | Changes |
|---|---|---|
| `eridu/llm.py` | `market/llm.py`, plus `preflight` and `previous_model_ids` from `run_llm.py` | No legacy prompt module. Structured CLI replies are refused. |
| `eridu/transport.py` | `market/v9/transport.py` | It defines its own `Wake` and uses the local backends and pre-flight. |
| `eridu/journal.py` | `market/v9/journal.py` | It takes a plain config and a rule-table fingerprint. One round is one day. |
| `tests/test_transport.py` | `tests/test_v9_slice5_transport.py` | Imports re-pointed at `eridu`. |
| `tests/test_isolation.py`, `tests/test_grok_isolation.py`, `tests/test_codex_retry.py`, `tests/test_agy.py` | the same names in `tests/` | Imports re-pointed at `eridu`. Runner-only checks dropped. |
| `tools/hidden_launch.py`, `tools/serve.py` | the same names at the root | none |
| `reference/agent-market-v9/viewer2/` | `viewer2/` | Frozen. The Eridu viewer (`viewer/`) is new code. |

## Reference only, never imported

`reference/agent-market-v9/` holds frozen copies of the v9 engine (`market/v9/`), its tests, its design documents (the spec, the review board and the findings) and its analysis scripts. Port from these deliberately, with tests. Do not import them.

## Third-party assets

| Path | Source | Licence |
|---|---|---|
| `viewer/assets/kaykit-medieval-hexagon/` | KayKit Medieval Hexagon Pack 1.0 by Kay Lousberg, www.kaylousberg.com: the free edition, and the EXTRA edition bought by the owner (ship, merchant cart, horses A to C, the riding horses in blue, green, red and yellow, the horse saddle, coloured carts, pawns and banners, workshops, lumbermills, shipyard, watchtower, town hall, docks, coast and sloped tiles, curvy river, fences, nature sets, boatrack, anchor, haybale, boat and market props) | CC0 1.0 (`License.txt`, the same in both editions). Only the models the City loads (203 model files: with the two river crossings, the castle, two towers, a banner, the stable and the blue market tent; on 2026-11-24 the four coloured horses `horse_<colour>_full` and `horse_saddle` were added for coin riders, and `cart_merchant` and `sack` now also serve the treasury wagon and the riders; on 2026-11-24 the EXTRA edition's `building_bridge_A` and `building_bridge_B` were added for main roads crossing the river; for the City redesign of 2026-11-24 (`docs/proposals/city-redesign.md`) the landmarks `building_market`, `building_townhall` and the wayside `building_shrine` in the four roof colours, the guild hall `building_barracks` in the four roof colours, the castle's level-1 walls `wall_straight` and `wall_straight_gate`, and the dressing of empty town hexes `cart`, `fence_wood_straight_gate`, `bucket_water` and `trough_long`; the town's ground is the pack's `building_dirt`, its streets the `hex_road` tiles already kept; on 2026-11-25 the EXTRA edition's `building_tower_A` in blue, green and yellow (beside the red one) for the turret of the level-4 house, and `building_tent` in red, green and yellow (beside the blue one) for the tavern landmark's pavilion, as the pack's tavern carries a barrel and barrels now mean wine) and the shared texture are kept. Kay Lousberg asks buyers not to resell unmodified copies; the repository is private. The viewer credits the author. |
| `viewer/assets/kaykit-forest-nature/` | KayKit Forest Nature Pack 1.0 (free edition) by Kay Lousberg, www.kaylousberg.com, supplied by the owner on 2026-11-23 | CC0 1.0 (`License.txt`). Only the 48 models the City scatters on the land and the city meadow (trees, bare trees, bushes, grass, reeds, pebbles, stones and boulders; `NATURE` in `viewer/src/city/looks.ts`) and the shared texture are kept. |
| `viewer/assets/kaykit-resource-bits/` | KayKit Resource Bits 1.0 (free edition) by Kay Lousberg | CC0 1.0 (`License.txt`). Only the 24 models used for stockpiles and for gold on the roads (since 2026-11-24 also `Gold_Nugget_Small` and `Gold_Bars_Stack_Large`, beside `Gold_Nuggets`, `Gold_Bars_Stack_Small` and `Gold_Bars_Stack_Medium`), their texture and the preview sheet are kept. |
| `viewer/assets/kaykit-board-game-bits/` | KayKit Board Game Bits 1.0 (free edition) by Kay Lousberg, www.kaylousberg.com, supplied by the owner on 2026-11-25 | CC0 1.0 (`License.txt`). Only the 20 models the City uses and the shared texture are kept: `meeple`, `flag_A`, `token` and `playerstand` in red, blue, green and yellow (each agent's meeple and its district's pieces, since 2026-11-25), and the toy houses `building_<colour>` in the same four colours, for the great-house monument (`MONUMENT_LOOKS` in `viewer/src/city/looks.ts`, since 2026-11-25). |
| `viewer/assets/kaykit-halloween-bits/` | KayKit Halloween Bits 1.0 (free edition) by Kay Lousberg, www.kaylousberg.com, supplied by the owner on 2026-11-25 | CC0 1.0 (`License.txt`). Only the temple monument's models and the shared texture are kept: `crypt` (the columned hall), `shrine_candles` (its altar), `candle_triple` and `lantern_standing` (since 2026-11-25), and `shrine` (copied first, not drawn now). |
| `viewer/assets/icons/` | Drawn for Eridu by the owner with GPT image generation (48 icons: 9 goods, 10 status, 15 for the programming language and 10 for agent states, added 2026-11-24; wine, loop, monument and library, added 2026-11-25) | The owner's. Scaled from 1024 px to 128 px; `viewer/src/icons.tsx` serves them. |
| `viewer/src/prototype/`, `viewer/public/brand/` & `docs/assets/` | ERiDU Explorer (Project ERiDU v13.0) procedural Three.js Mediterranean architecture (`viewer/src/prototype/assets/`), canonical monochrome SVG wordmarks (`open-eridu-logo.svg`, `project-eridu-logo.svg`, `open-eridu-sun-mark.svg`), GitHub theme-aware brand SVGs and live showcase captures (`docs/assets/`), ruler portraits, building vignettes, and PBR material maps | 100% original project assets (MIT License). ERiDU Explorer loads zero KayKit files, and the public site release bundle excludes all KayKit `.gltf`/`.bin` assets; the KayKit packs above are retained strictly for the optional legacy `?classic=1` viewer (`viewer/src/city/`). |

Note for public distribution: KayKit packs carry CC0 1.0 (`License.txt`), while Kay Lousberg requests buyers of the EXTRA edition not to resell unmodified standalone asset packs; prior to flipping a mirror public, maintainers may optionally prune unused `?classic=1` EXTRA files without affecting ERiDU Explorer (Project ERiDU v13.0).

KayKit City Builder Bits was used by the first City and was removed on 2026-11-23 when the City moved to the medieval pack. It is in the git history.
