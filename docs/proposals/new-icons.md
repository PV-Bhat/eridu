# New icons for the language upgrade and castle levels 2 and 3

Answer from GPT-6.2 Sol (high, read-only, 2026-11-25), asked with both proposals and four existing icons as style samples. The owner draws the icons; until then each name falls back to a coloured dot.

## 1. New icons

| File name | Where it appears | What it must say at 18 px |
|---|---|---|
| `wine.png` | City and Network stock displays, goods transfers, winery output, and monument delivery bills | Wine, the good. A broad goblet with a visible pool of burgundy wine. |
| `library.png` | City castle card’s level 2 unlock and the shared library in Advanced → Programs | A shared collection of code. Three bound books on a shelf, distinct from the single book for an agent’s program. |
| `loop.png` | Advanced → Programs, beside each `for` or `while` loop’s pass count in firing history | This block repeats. One bold circular arrow. The adjacent text gives the loop type, pass count, and what ended it. |
| `monument.png` | City castle card’s level 3 unlock and monument project cards | A landmark the settlement builds together. One stone column on a broad plinth, shared across all monument kinds. |

## 2. Reuse existing icons

- **Winery.** Use `wine.png` as the output marker, following the Network’s existing pattern. In the City recipe, show `grain.png` + `furniture.png` → `wine.png`. Use `building.png` for construction or upgrades and `starved.png` for the existing starvation state. The City model and barrels identify the winery itself.
- **Castle works and monuments.** Keep `commission.png` on the castle card and `building.png` for work underway. Reuse the goods icons in delivery bills. Show contributor counts and book value in text, including “Wine from 2 of 3 agents” and “Cost + 5%.” The shrine, toy houses, and towers already have distinct silhouettes in the City models.
- **Programs and the library.** Keep `program.png` for an agent’s program, `policy.png` and the signal-kind icons for library entries, and `lookup.png` for direct program lookups. Label **Publish** and **Import** in text. Render `if`, `let`, `try`, `break`, and `return` in the existing plain-language step display. Use `refused.png` for an actual refusal inside `try`, with text showing that execution continued.
- **Agent state.** Use the proposed upright and lying-down meeple models in the City and retain `awake.png`, `asleep.png`, and `woken.png` in the Network.

## 3. Image-generation prompts

**Shared style.** Match Eridu’s bread, policy tile, lever, and sealed crate. Create a centered 128 × 128 transparent PNG with one chunky, hand-painted medieval game object in three-quarter view. Use warm upper-left light, amber highlights, deep brown shading, simple facets, and a crisp silhouette. Keep it legible at 18 px, with no lettering or background.

- **`wine.png`** — A squat pewter goblet with a wide oval rim, a short stem, and clearly visible deep burgundy wine.
- **`library.png`** — Three thick leather-bound books on a shallow oak shelf, with big rust, ochre, and muted teal spines and one book leaning.
- **`loop.png`** — One nearly closed circular arrow carved from thick amber wood, with an oversized arrowhead and a wide open center.
- **`monument.png`** — A stout pale sandstone column with a square cap and a wide two-step plinth, with large sunlit faces.