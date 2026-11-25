# City redesign: planned towns that grow (proposal)

Status: approved and built, 2026-11-24 (owner: "Approve and build", then "commit it"). Viewer only; the game is not touched. The shots in `city-redesign-shots/` compare the new City with the old one on the same runs.

## Why

The City looked good with about 6 buildings per agent: each building stood alone on its hex, with grass round it. At 60 to 90 buildings per agent, drawing every building gives a wall of roofs (owner, 2026-11-24). City builders such as Caesar 3 look intentional for five reasons: streets come first and every building fronts one; the town has its own ground (paving, plazas) and grass only outside; buildings are zoned by function; a few landmarks give hierarchy; and leftover space is decorated. This proposal applies those five rules with the KayKit Medieval pack we own, and adds compression so a district stays readable at any size.

## 1. Zones that follow the economy

Each district is three rings round its yard, in the same order as goods flow in the game:

| Zone | What stands there | Ground |
|---|---|---|
| Core (next to the yard) | houses, a well; a market when the district is large | town ground |
| Workshop ring | bakery, weavery, kiln, joinery (the models the City uses now) | town ground |
| Countryside | farms, flax fields, clay pits, woodlots (whole-hex fields and pits, as now) | grass |

Raw goods come in from the countryside, become goods in the workshops, and feed the houses in the core. The layout tells the story without labels.

## 2. Streets first

- Each district gets real road tiles (`hex_road_A` to `hex_road_M`, which join up correctly): a ring street between the core and the workshops, and short spokes to the main road.
- Every building hex touches a street. No building stands inside a solid block.
- Between districts, one main road from each district to the castle and one from the castle to the docks (as now), on road tiles, with bridges where a road crosses the river.

## 3. Town ground

- Inside the core and the workshop ring, the ground is the town's (`building_dirt` plots or `hex_transition`, whichever looks better), so a district reads as a town, not as buildings dropped on a field.
- Grass only in the countryside ring and between districts.

## 4. Compression: one building per hex, counted

- Each hex shows one kind of building at its highest level, with grass or town ground round it, as in the old City.
- When an agent has several of one kind, the hex carries a count badge (for example "×12").
- How many hexes a kind gets: proposed `1 + floor(log2(count))`, at most the count itself. So 1 building gives 1 hex, 2 give 2, 4 give 3, 8 give 4, 16 give 5, 64 give 7, 152 houses give 8. The badges split the count between those hexes.
- A district therefore grows from about 6 hexes at the start to about 30 at 365 buildings: expansion is visible, never a wall.
- Pointing at a hex shows exactly what is there (kind, level, count, what it made the day before).

## 5. Landmarks for hierarchy

Landmarks are earned from the game state, so they mean something:
- A tavern in the core once the district has its first level-3 house.
- A market at the district's centre once it has a workshop of every kind.
- A town hall once most of its buildings are level 3 (proposed: at least half).
- A church once it has a proposed 10 level-3 houses.
Landmarks take a whole hex at a larger scale than houses, so the eye has anchors.

## 6. Decoration fills the gaps

Hexes left over inside the town ground get, by a fixed seeded rule: wells, haybales, fences, trees, a shrine, carts or barrels from the pack. Nothing looks unfinished; nothing is random from one load to the next.

## 7. Life

Carts on the streets at one speed (as now), the agent's pawn at its yard, and the treasury wagon and riders on the roads.

## What stays

The castle and plaza, the sea, harbour and ships, the river, the clay and parchment look, the one-speed rule, the split of deliveries between an agent's districts, and the cards behind every building.

## Checks before it ships

Shown side by side with the old City on the same runs: a small game (demo-programs, about 6 buildings per agent), the live-sized games (sol-machines-02 and neon-machines-01 at days 10, 50 and 100). The owner decides from screenshots before anything is committed.
