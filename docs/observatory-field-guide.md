# A field guide to the 3D Observatory

## Start with a question

Use the west rail to change lenses. **Tools** holds camera presets, lighting and sharing. **Study day** sits on the timeline next to the act switch. A comparison starts with building changes when present, then looks for a metric with nonzero changes. The selected measure and the pinned day appear above the district list.

Can a district do more work while its agent sleeps? Pick an exported run and pause on a busy day. Open **Study day → Sleep**. Choose a sleeping agent with a recorded firing. Read its policy and inspect the condition, inputs and actions. Then check **Trade** for a transfer dispatched by that policy. If no such transfer occurred, examine which action the rule took or whether the engine refused it.

In **Growth**, pin the day, then step to the next day. Pick **Firings** and **See valley**. Each stem anchors one district. The height above the pale line measures the absolute change from the pinned day. Teal represents an increase and red a decrease. Heights rescale to the largest change for each pair of days. Read the signed numbers when comparing across frames. Choose a district to visit it. Close the study to clear the bars.

**Export JSON** includes the run, seed, day, rules and fingerprint fields when available, district measurements for the current and pinned days, and the current day's trade and signal records. It contains summaries of the policies. Use the policy inspector for the actual program. Missing event data precludes comparisons of firing counts. A simultaneous rise in workers and policy firings alone cannot establish cause.

## Read the networks

- In the **Trade** matrix, rows send and columns receive. All goods counts observer ledger legs, including multiple legs grouped into one route. Choose one commodity to compare quantities. Select a filled cell to see the records between that pair.
- Use **Map routes** to locate flows. The map colors districts by net flow for the chosen goods and dispatch filter. The automation percentage compares policy routes with all routes for the chosen goods. Dispatch filters narrow the quantity, route and leg totals underneath. Compare goods in their own units. Adding their quantities gives a unit count with no price weighting.
- A trace exposes the ledger route. **Follow shipment** works when an active vehicle represents that route. It can wait for departure. Release the camera to stop following. The city animates a bounded fleet, so some recorded transfers have no active vehicle.
- Select a merchant vessel in the river and choose **Follow shipment**. Release the camera, then choose **Open linked transfer** if it appears. Read the cargo, sender, recipient and dispatch on that record. A passing vessel can have no linked transfer. The porters, mounts and berthing maneuvers illustrate life on the river.
- In **Trade → Streets**, pulse speed scales logarithmically with transfer quantity. Consult the ledger for the exact amount. Pulse speed does not measure delivery time.
- In **Signals**, inspect the sender and recipient, then open a policy to see its inputs. An available link and a firing are distinct observations. Use **Split** to compare the city and the analytical layer.

The engine is non-spatial. Road geometry, driving time, docking, extra vegetation, light and weather are visual interpretations. Traffic congestion cannot explain an engine refusal. Several recorded buildings may share a model at high density. For counts, use the observer and district totals. A level preview changes the drawing only. Clear it to study the actual run levels. River reflections use the currently visible waterfront and fall back to the sky beyond the screen.

For a classroom projection, turn on **Tilt-shift diorama** in the display controls and press **H** for Photo Mode. Use **Capture PNG** to save the view without the controls. Press **H** again to return. Keep the lens off when inspecting fine detail or comparing rendering performance.

## Compare the machine years

Press **F** and choose **Fig 4 · Machine pace**. Each row is one archived continuation. Select a row, choose a peer and move the time slider. The peer selector requires an identical seed, agent count and full rules hash. An empty peer list means the archive lacks a match. The rules filter narrows the available rows.

Each cell compares one ten-day score gain to that run’s first ten machine days (100–110). Read the daily gains alongside the ratios. A slow start can make later ratios look large. Hatching starts with the first interval that includes an unobserved day. A dash means the baseline was nonpositive. Day 400 includes settlement. The archive is a fixed sample of 76 continuations even when more local recordings are available. Matching these fields controls only those three differences.

Switch the timeline to **Act II** to inspect the continuation in a single recording. The city preserves the day 100 spatial snapshot as machine scores advance. Compare the same camera at days 100, 250 and 400. The height of the outlying workshops and the vermilion standards along the avenues responds to the recorded score multiplier on a logarithmic scale, capped at 40×. Their positions illustrate growth. They add no buildings to the ledger. Country plots, guild belltowers and foot traffic illustrate settlement scale. Consult recorded counts, policies and event data for measurements.

## Read a city in place

Open **Lenses → Score** to replace each guild seat with a column in the house color. Hover a cap for the recorded wealth or select a column to inspect its agent. On the linear scale, a district worth half the current peak rises half as high. **Log** uses log(1 + wealth) to make smaller districts easier to compare. Negative balances sit at the baseline. The range follows the observation, so compare the displayed numbers when stepping between days.

**Show Citadel Total Score Bar** gives the city its own bronze column. It shares the district ruler up to the peak. From that first brass collar upward each additional course represents a doubling of the total. Read the exact value at the crown or in the sheet. In Act II, the district observations still describe the final Act I snapshot.

Open **Custom** and try **Score columns + Signals**. Then switch to **City**, turn on **Trade → Streets** and **Policies**, and choose one commodity. The recorded links show who communicated or exchanged goods. Check the event trace before attributing a transfer to a signal. In Split Compare the left side stays in City. The right shares the camera and landmarks, with only the requested score substitutions.

## Tune the display

Open **Tools → Display & Settings**. **Maximum** keeps the original meshes and enables the highest quality effects, subject to the device texture limit and a 12 megapixel back buffer. **Balanced** adapts trim and shading across distance. **Performance** favors lighter geometry. Choose **Light** or **Full** under Buildings to lock that choice independently of the other controls. The browser remembers display preferences locally. These preferences leave the recording unchanged.

Zoom in on a cart to see the load, turning wheels and shadow on the paving. During playback the animation clock eases toward a cadence of 1, 1.26, 1.52 or 1.78 times normal at 1×, 2×, 4× and 8× respectively. The timeline advances through recorded observations. Stride and wheel motion illustrate journeys, so use the ledger for the timing of an exchange. A wake forms behind a moving vessel and persists along the path it actually sailed. A newly opened paused snapshot has no wake history.

## Run matched controls without a model key

From the repository root with the usual engine environment installed, run the following command. Pick a fresh output directory for each experiment.

```sh
python tools/city_benchmark.py --seeds 11 19 --agents 3 --days 10 --out research-runs/paired
```

This plays Steward and StewardMachine separately on the same castle seeds and seat counts. Each export runs the engine audit. Compare score **and** compute surplus within each seed in `benchmark.csv`. The table includes the rules digest and a SHA-256 digest of the final observer snapshot. Keep the SQLite journals locally for independent replay. These are control programs, separate from the published model benchmark.

Point the viewer at the parent directory of the exports. Replace the example path with the archive directory to use other recordings.

```sh
cd viewer
npm ci
export ERIDU_REPLAY_ROOT="$(cd ../research-runs/paired && pwd)"
npm run dev
```

In PowerShell use `$env:ERIDU_REPLAY_ROOT = (Resolve-Path ../research-runs/paired).Path` in place of the export command. Open [Steward on day 10](http://localhost:5173/?run=Steward-n3-s11&day=10&play=0) and switch to its paired control from the run chooser. Local recordings take precedence during development if two runs share an ID.

## Share a replay

A link from **Tools → Share** assumes the recipient has access to the same recording at the same host. Localhost addresses point to the recipient's own computer. To distribute the viewer and a set of recordings together, keep the same environment variable and run this command in `viewer/` in a second shell.

```sh
npm run pack:city -- Steward-n3-s11 StewardMachine-n3-s11
```

The command creates a new folder under `output/replays/`. After a successful build, serve the **whole folder** from a static HTTP server. For a local check, in that folder run `python -m http.server 8080 --bind 127.0.0.1` and open [the packaged recording](http://127.0.0.1:8080/?run=Steward-n3-s11&day=10&play=0). The relative asset paths also work under a site subdirectory. A regular production build does not include local recordings.

**Review the files before sharing.** The pack includes the normal public viewer assets, benchmark corpus and community gallery. For selected runs it contains observer manifests, aggregates, snapshots, projected events and optional machine continuations. Public agent messages and policies can contain sensitive text. The packer checks event types and envelope keys. It does not redact the contents. It excludes the journal, raw event logs and private directories. The `replay.sha256` file covers the selected data and catalog, not the JavaScript build. On systems with GNU coreutils, check it from the pack directory with `sha256sum -c replay.sha256`. A digest checks file integrity. For engine verification retain the original audit trail.

## Measure the renderer on an actual run

Use an optional Playwright installation, for example `npm install --no-save --package-lock=false playwright` then `npx playwright install chromium` in `viewer/`. To use an existing installation set `PLAYWRIGHT_MODULE` to its absolute module directory and optionally `BROWSER_PATH` to a Chromium-compatible executable.

```sh
npm run measure:city -- "http://localhost:5173/?run=astra-castle-n20-01&day=100" output/review
```

The script verifies the run and day, then measures three passes at each of two elevations in a 1440 × 900 viewport. Each sweep has 54 measured camera steps after warmup. It requires a rendered frame for every step and rejects day drift. It reports browser, GPU, scene counts, timing, draws and triangles. The optional final directory enables camera captures and a pin, step and export check. Omit it to time an older viewer without Study day.

Compare the same GPU, browser, settings, run and day, one instance at a time. Report the spread as well as the median. These numbers measure camera motion on a paused observation. They do not measure loading time, full-speed playback, model quality or engine throughput.

For playback, start with at least 24 days remaining.

```sh
npm run measure:city -- "http://localhost:5173/?run=astra-castle-n20-01&day=56" --playback
```

The four consecutive six-day windows exercise 1× through 8× in order. The report includes observed days per second, rendered frames, frame intervals, delays over 100 ms and individual day arrivals. Replay identical windows on both revisions. The windows span different city sizes and event loads, so differences between windows alone cannot isolate the cost of a speed setting.
