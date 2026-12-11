# River Atlas field guide

Start the viewer with `npm ci` and `npm run dev` in `viewer/`. The opening map uses [Ziggurat Metro](../submissions/openeridu-ziggurat-metro-01/), a deterministic OpenEridu reference simulation. Its scripted policies make it useful for tracing mechanisms. Use the separate castle benchmark archive to explore recorded model behavior.

## A classroom exercise

1. Choose **Guided tour**. In **Trade**, follow a shipment from sender to recipient. Select a district to isolate its links. A payment and a shipment are two different movements.
2. Advance to **Designs**. On day 39, Amber has built a copy of Crimson’s kiln design. Step back to day 38 and ask which district had to originate the design first. A link establishes reuse. It cannot tell us why the builder chose it.
3. Use **Wake** to compare end-of-day status with the number of policy firings during that day. A firing counts an event, including a refused attempt. These two observations alone cannot establish that an agent was asleep at the exact moment a policy fired.
4. Pin a day, change the date and inspect **Wealth**. The inspector compares the current observation with the pin, even when you rewind. Without a pin it compares adjacent days. Compare the leading share with an equal split.
5. In **Benchmark lab**, compare Sol and Neon at day 163. Move the cursor to day 164. Only one series still has an observation. Discuss what would go wrong if the chart kept the missing score flat.

Drag the map to pan. Use the wheel or zoom controls to inspect a district and the frame icon to recenter. The moon switches to illustrative dusk. Space plays or pauses when the map has focus. Left and right step through days. Keys 1–5 change layers. The bottom chart shows the full recorded score history, including later days, with tower construction marked by diamonds.

The public **Share** link records the city, day, lens, selected seat, pin and lighting. **3D city** opens the same snapshot with compatible trade or wake overlays. The 3D Tools menu links back to the atlas. Full 3D rendering requires WebGL. Local file imports have no public share link.

## What the map measures

Each district corresponds to one manifest seat, with the same color name as in 3D. Its location stays fixed throughout the run. The map is a schematic. Geography, roads, sails, lighting, birds and distances carry no measured meaning. Each district draws a sample of up to twelve ordinary structures and the three highest-tier standing towers. Use the inspector for the actual counts. The citadel appears when the castle has a recorded level.

| View | Reading |
|---|---|
| City | Score comes from the snapshot, checked against the daily summary at packing time. Workers and privately owned buildings are summed across the selected seats. A plus mark means the district has more buildings than on the pinned day. |
| Trade | Daily peer-to-peer `give` and `take` flows. Signed v11 pairs contribute their negative leg once. OpenEridu contributes its positive directed flow. Lines combine equal directions and thicken up to four events. Consult the list for units and goods. No exchange rate is assumed. The 3D trade view also includes harbor traffic. |
| Designs | An adopted tower connects its designer to its current owner. Only towers recorded in the snapshot and built by that day are eligible. Multiple copies can share a line. |
| Wealth | The map bars scale to the largest positive seat balance on this day. The ranked list shows signed values and bar magnitudes. Shares use the sum of seat wealth and are withheld for negative balances or nonpositive totals. City score has its own starting baseline and may include public works. |
| Wake | The flag comes from `seats[id].auto.awake`. Firings count `policy_fired` events. Missing event files produce unavailable values. An empty recorded file means zero events. |

**CSV** exports every seat-day, including a zero-based manifest seat index. City score repeats for each seat. Count it once per day. Empty event fields mean unavailable observations.

## Run a benchmark on your machine

Use Python 3.12+ and Node 22.12+. From the repository root, install the engine and run the paired controls.

```sh
python -m pip install -e ".[dev]"
python tools/river_benchmark.py --seeds 1 2 --agents 3 --days 12
```

The first tokenizer load may require network access. No provider keys or model calls are used. Select **Benchmark lab → Compare local runs** and choose the resulting `.river.json` files together. For a single map, open the city chooser in the atlas and select one file. Use a fresh `--out` directory to repeat a benchmark.

The frozen v11 engine has a platform limitation for separate experiments using model CLIs. On Windows, timeout cleanup uses `taskkill /T` to stop the whole process tree. On POSIX, it kills the direct process only. A surviving descendant can hold the output pipes open and delay return. The two deterministic controls do not launch model CLIs.

Both controls run the unchanged `castle` preset. Steward issues actions directly. StewardMachine compiles a plan into policies. Compare the resulting implementations as controls. They can differ along several dimensions. With three agents, seed 1 and twelve days, the current controls both reach 618 points and the respective compute surpluses are 0 and 66. Recheck that observation in `benchmark.csv` alongside the rules fingerprint and replay digest. Keep the audit journal for replication.

### Reading the comparison

The built-in lab reads only the [release corpus](eridu-v11-corpus.json). Of 98 recorded runs, 76 have machine continuations. Every archive series starts at day 100. Imports start at day 1 and are explored separately. The lab labels matches by seed, agent count and identical rules hash. This leaves model pin status, compute, prompts and other differences to inspect. A single pair is descriptive evidence.

- **Per agent** divides by the original seat count. **Multiple** divides by the first score, provided it is positive. **Daily gain** requires both adjacent observations. Local compute surplus appears only for complete compute series.
- The cursor gives the same calendar day for A and B. Hatching starts at the last shared day. The paired CSV leaves unobserved values blank through the longer horizon.
- Each heat strip divides the mean daily gain in a ten-day block by the mean daily gain in the first ten days. The final block uses its actual length. A nonpositive or unavailable baseline yields no ratio. This display does not replace the thirty-day regime classifier in **Findings**.

## Distribute a replay

From `viewer/`, run either command with a completed observer directory. Choose a new output file.

```sh
npm run river -- ../runs/NAME/export/observer example.river.json
npm run classroom -- ../runs/NAME/export/observer output/lesson.html
```

The HTML bundles the map, guide, data and CSV export. The file opens directly in a modern browser. With no arguments `npm run classroom` packages the public Ziggurat Metro example. The atlas accepts one JSON file up to 32 MiB. The lab accepts multiple files totaling up to 64 MiB. Each run needs a distinct ID. Replays support 1–100 seats and 1–5,000 consecutive days.

For a classroom without network access, run `npm run classroom -- --lab` in `viewer/`. Copy `output/Benchmark lab.html` alongside the lesson. It embeds the public v11 archive. Open it directly to explore the continuations or choose **Compare local runs** and select two or more `.river.json` files. **Show archive** returns to the public data. Share the file itself or export the paired CSV. Web links are disabled offline.

The [packer](../viewer/scripts/river.mjs) reads only the observer manifest, daily summary, snapshots and public events. It emits `eridu.river/1` with run ID, seed, rules hash, seat IDs and the daily measurements above. It omits messages, prompts, replies, plans and journals. Inspect the remaining identifiers and metrics before redistribution. Keep local journals and the adjacent private export out of shared folders. A portable file is a projection. For independent verification, use the original journal or [community submission verifier](../OPEN_ERIDU.md).

For static hosting, set `VITE_BASE_PATH` to the deployment path, such as `/eridu/`, then run `npm run build` and serve `viewer/dist/`. Only registered public cities are packed into the gallery. The full 3D route can use optional web fonts and local runner features require the dev server. The renderer, scene assets and chart corpus load separately from the opening atlas.
