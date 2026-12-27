---
description: Repository rule for Eridu-e11 requiring rich visual communication whenever complexity benefits from charts, dashboards, diagrams, or screenshots.
---

# Eridu-e11 Repository Rules

## Visual-First Communication Rule (Owner Mandate — 2026-12-16)

Whenever a response, research update, experiment analysis, budget/quota plan, or status report surpasses simple 1–2 paragraph complexity—or whenever visual media communicates more clearly than dense prose or raw tables—you **MUST** communicate using rich visuals alongside concise narrative:

1. **Inline Interactive Visuals (`<agent-embed>`):** Use compact, responsive HTML/SVG charts (`<= 450px` tall) via the `generative_ui` skill for scaling curves, quota gauges, pipeline funnels, and quick comparisons directly in chat.
2. **Standalone Interactive Dashboards:** For multi-tab research progress updates, cross-model comparisons, SFT/evolution pipelines, or live experiment monitoring, build a full standalone HTML dashboard artifact and link it prominently.
3. **Charts, Graphs & Screenshots:** Include publication-grade figures (matplotlib PNGs in `docs/figures/` or copied to the artifact directory when embedded in markdown artifacts), Mermaid architecture/workflow diagrams, and viewer/UI screenshots whenever relevant to make progress and tradeoffs immediately scannable.
4. **Data Grounding:** Every plotted value, metric, quota percentage, and run status must be read directly from repo artifacts (`run.sqlite`, `run_manifest.json`, `data/*.json`, `runs/*quota*.csv`, or live quota checks)—never estimated without explicitly labeling it as a projection.

## Live Interactive UI Verification & Feed-First Reporting Rule (Owner Mandate — 2026-12-19, updated 2026-12-25)

For any large UI, dashboard, or 3D viewer changes, both implementation agents/swarms AND `PANEL` reviewers **MUST** test the live application directly using browser automation / computer use (Playwright, Node CDP over Edge/Chrome, or browser tools) with real pointer clicks, keyboard input, viewport resizes, live screenshots, and interaction video capture. Never rely solely on code diffs, synthetic hooks, or curated screenshots to sign off on UI quality.

**Work is NOT complete until live visual evidence is posted inline on the owner's chat feed.** Follow the global `owner-visual-reporting` skill (`C:\Users\astro\.gemini\config\skills\owner-visual-reporting\SKILL.md`): compress inline feed images to `< 500 KB` JPEGs in the artifact directory, visually inspect every image via `read_file` before posting, never use relative `<img>` paths inside `<agent-embed>` iframes, and proactively report every major UI, research, or quota milestone visually.

## Priority Research Corpus (Owner-Curated — 2026-12-16)

`docs/PRIORITY_RESEARCH.md` is the **Tier-0 owner-curated research corpus** holding papers, technical releases, and benchmarks explicitly flagged as critical to OpenERiDU:

1. **Always Consult:** Before designing new experiments, choosing SFT/MARL recipes, proposing ablations, or framing related work, read `docs/PRIORITY_RESEARCH.md` and connect decisions to its active entries (`PR-001`, ...).
2. **Append-Only Preservation:** When the owner adds a new paper or screenshot, archive any primary visual evidence in `docs/assets/priority-research/`, append a structured sequential entry (`PR-00X`) without compressing prior entries, and update the top Quick-Reference Index.
