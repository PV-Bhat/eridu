# Proposal: castle levels 2 and 3, wine, monuments, and board-game pieces in the City

**Status:** owner's direction, 2026-11-25. Decided items are marked. Numbers are not set: each one needs the owner's
figure or the owner's sign-off on a derivation from existing tables (as the castle level 1 bill is derived). Nothing is
built. It comes after the program-steps upgrade (`program-steps.md`).

## The castle's levels

| Level | Unlocks | Status |
|---|---|---|
| 1 (today) | Guild halls | Built |
| 2 | The shared library (agents publish signals and policies that others import) | Decided |
| 3 | Monuments | Decided |
| 2 | Wineries and wine (with the library), so wine stocks exist before the monuments need them | Decided |

Each level is built like level 1: any agent delivers goods or coin into escrow, the level completes at the close when
its bill is met, and unfinished works are refunded on the last day. A level needs the one before it.

## Wine (new good) and the winery (new building)

- **Why (owner):** monuments should force real coordination, as in Caesar III, where a temple needs goods from several
  sources. Wineries unlock at a castle level, so agents must notice the unlock, wake and plan together instead of
  sleeping through it.
- **The winery** is a processor with two inputs: it turns **grain and furniture** into **wine**. Levels 1 to 3 as for
  every building (slots, output per worker, upkeep and costs from the existing tables). Decided.
- **Wine** is a new good: stocked, given, taken, listed, delivered. Open: its reference price, the input amounts per
  unit of wine, whether traders buy it, and whether houses ever need it. Proposed derivation for sign-off: one unit of
  each input per unit of wine, and a reference price that keeps processing's existing value added (today one raw good
  at price 1 becomes one processed good at price 3).
- **This changes the game:** a ninth good and a ninth building type. Results after the change are not comparable with
  rounds 1 to 3 on score alone; the run notes will say so. Bots, the manual, the viewer and the audit all learn wine.

## Monuments (castle level 3)

- **Kinds (decided):** a church (the Medieval Hexagon `church`, until now a landmark the viewer drew for ten level-3
  houses: owner, 2026-11-25), a temple (the Halloween Bits `shrine` model), the toy houses (the Board Game Bits
  `building_<colour>` models), and one or two defence towers and buildings (the Medieval Hexagon EXTRA
  `building_tower_A`, `building_tower_B`, `building_watchtower`). Towers are decorative: no defence rules. Names of
  the kinds are the owner's to confirm.
- **Value (decided):** a finished monument's book value is everything that went into it **plus 5%**.
- **Cost (decided rule):** each monument costs a **multiple of the castle level 1 bill**. The owner chooses the multiple
  for each kind. Very expensive by design: lots of produced goods relative to everything else in the game.
- **Coordination (decided, all three):**
  1. **Built together at the castle:** any agent delivers into the monument's escrow, as for castle works.
  2. **Needs all processed goods:** every monument's bill includes bread, cloth, bricks and furniture.
  3. **Needs several agents:** a monument completes only when enough different agents have contributed. The temple
     needs **wine from 3 different agents** (owner). The minimum for the other kinds is open.
- A monument counts in the settlement's wealth at its book value, like the castle.

## The City viewer

- **Agents become meeples** (Board Game Bits `meeple_<colour>`); a sleeping agent's meeple lies down. Decided.
- **Board-game pieces in each district, in the agent's colour:** flags, tokens, a player stand. Decided in principle;
  the exact pieces and places come with the viewer design.
- **The barrel leaves the house:** a level-2 house is no longer drawn as a home with a barrel. Barrels move to the
  winery, where they belong. Decided.
- **Monuments** use the church, the shrine, the toy houses and the towers above, near the castle.
- **The church stops being an earned landmark.** Districts still earn a tavern, a market and a town hall (drawn by
  the viewer only); a church appears only when the agents build one as a monument.
- **Colours:** the packs have four colours (red, blue, green, yellow); purple exists only for player stands and tiles.
  A fifth agent (and larger games) needs a tint of the shared texture. Proposed: tint in the viewer, no new art.
- Both packs are CC0 (`License.txt` in each). PROVENANCE.md will list every model the City loads, as today.

## Decisions still open

1. Wine: input amounts, reference price, traders, houses (or sign-off on the proposed derivation).
2. The castle level 2 and 3 bills (a rule like level 1's, or figures).
3. Each monument kind's multiple of the castle level 1 bill, and its minimum number of contributing agents.
4. The library's rules (publish, import, update, credit), in a short proposal of their own.

## Order of work

1. The program-steps upgrade (approved), with its reviews and checks.
2. Castle level 2: the library, wine and wineries.
3. Castle level 3 and monuments.
4. The viewer: meeples and district pieces (independent of the engine: can start at any time), then wine, wineries and
   monuments as each lands in the engine.
Each step: tests, review loops, bot baselines and a delivery check, then a run list for the owner's yes.
