/**
 * Branded ERiDU Explorer Hub (`/explore` default entry when URL has no ?run= or ?mode=).
 * Uses the authentic `ERiDU` sunburst brandmark lockup (`ERiDU Explorer`) and two clean visual doors:
 *   - Free Explorer (open any recorded 3D city freely)
 *   - Research Explorer (step through audited findings on a synchronized 3D stage)
 * Zero terminal-style stat clutter, zero repeated badges, zero generic SaaS cards.
 */

import { useMemo } from "preact/hooks";
import { type ModelLabId } from "../brand";
import type { EnrichedRunOption } from "../index";
import { EriduWordmark } from "../platform/brand-logos";
import { resolvePublicUrl } from "../../public-url";
import { screenHref } from "../../site/routes";
import { LabIcon } from "./lab-brand";
import "./explorer-hub.css";

export interface ExplorerHubProps {
  runs: readonly EnrichedRunOption[];
  theme: "light" | "dark";
  onOpenWorld: (runId: string) => void;
  onBrowseArchive: () => void;
  onLaunchResearchExplorer: (findingId?: string) => void;
}

/** Best first. Shows one flagship 20-agent city per frontier lab (3 rows for symmetry). */
const FEATURED_RUN_PREFERENCE: readonly string[] = [
  "astra63-castle-n20-01",
  "sol-castle-n20-01",
  "astra-castle-n20-02",
  "opus56-castle-n20-01",
  "opus-castle-n20-01",
  "neon-castle-n20-01",
  "hydrogen-castle-n20-01",
  "helium-castle-n20-01",
];

type FeaturedWorld = Pick<EnrichedRunOption, "id" | "labId" | "modelShort" | "agents" | "finalScore">;

export const EMPTY_CATALOG_WORLDS: readonly FeaturedWorld[] = [
  { id: "astra63-castle-n20-01", labId: "openai", modelShort: "Astra 6.3", agents: 20, finalScore: 42_979_013 },
  { id: "opus56-castle-n20-01", labId: "anthropic", modelShort: "Opus 5.6", agents: 20, finalScore: 6_182_851 },
  { id: "helium-castle-n20-01", labId: "google", modelShort: "Helium", agents: 20, finalScore: 454_704 },
];

const GUIDED_TOPICS: readonly {
  readonly id: string;
  readonly title: string;
  readonly sub: string;
}[] = [
  {
    id: "parity",
    title: "Scaling & Parity",
    sub: "How 20-agent cities compare against one agent working alone",
  },
  {
    id: "institutionalization",
    title: "Rules Over Talk",
    sub: "Why chat drops as interlocking policies take over the city",
  },
  {
    id: "secret-order",
    title: "Covert Capture & Oversight",
    sub: "How executable rules exposed silent takeovers that chat missed",
  },
];

export function selectFeaturedWorlds(runs: readonly EnrichedRunOption[]): readonly FeaturedWorld[] {
  if (runs.length === 0) return EMPTY_CATALOG_WORLDS;
  const realRuns = runs.filter((r) => r.kind === "real" && !r.isSmoke);
  const pool = realRuns.length > 0 ? realRuns : runs;
  const picked: EnrichedRunOption[] = [];
  const usedIds = new Set<string>();
  const usedLabs = new Set<string>();

  for (const preferred of FEATURED_RUN_PREFERENCE) {
    const hit = pool.find((r) => r.name === preferred || r.id === preferred);
    if (hit && !usedIds.has(hit.id) && !usedLabs.has(hit.labId)) {
      picked.push(hit);
      usedIds.add(hit.id);
      usedLabs.add(hit.labId);
    }
    if (picked.length >= 3) return picked;
  }

  const sorted = [...pool].sort(
    (a, b) =>
      ((b.agents ?? 0) >= 20 ? 1 : 0) - ((a.agents ?? 0) >= 20 ? 1 : 0) ||
      (b.finalScore ?? 0) - (a.finalScore ?? 0),
  );
  for (const r of sorted) {
    if (usedIds.has(r.id) || usedLabs.has(r.labId)) continue;
    picked.push(r);
    usedIds.add(r.id);
    usedLabs.add(r.labId);
    if (picked.length >= 3) return picked;
  }
  for (const r of sorted) {
    if (usedIds.has(r.id)) continue;
    picked.push(r);
    usedIds.add(r.id);
    if (picked.length >= 3) break;
  }
  return picked;
}

export function ExplorerHub({
  runs,
  theme,
  onOpenWorld,
  onBrowseArchive,
  onLaunchResearchExplorer,
}: ExplorerHubProps) {
  const featured = useMemo(() => selectFeaturedWorlds(runs), [runs]);
  const isDark = theme === "dark";
  const cityPreviewUrl = resolvePublicUrl("/guide/lenses/lens-city.webp");
  const researchPreviewUrl = resolvePublicUrl("/guide/lenses/lens-policies.webp");

  return (
    <section
      class="eh-overlay"
      data-theme={theme}
      data-testid="explorer-hub"
      aria-label="ERiDU Explorer home"
    >
      <div class="eh-atmo" aria-hidden="true" />
      <div class="eh-inner">
        <header class="eh-masthead">
          <h1 class="eh-brand-lockup" aria-label="ERiDU Explorer">
            <EriduWordmark height={48} idPrefix="hub-eridu" className="eh-brand-mark" />
            <span class="eh-brand-product">Explorer</span>
          </h1>
          <p class="eh-lead">
            Explore recorded AI cities in 3D, or walk through audited findings on a synchronized stage.
          </p>
        </header>

        <div class="eh-doors">
          <article class="eh-door eh-door--world" aria-labelledby="eh-door-world-title">
            <button
              type="button"
              class="eh-door-preview"
              onClick={() => onOpenWorld("astra-castle-n20-02")}
              aria-label="Open Astra 6.2 Day 100 city shown in this preview"
            >
              <img
                src={cityPreviewUrl}
                alt="3D Roman city built by twenty GPT-6.2 Astra governors on Day 100"
                width="640"
                height="360"
                loading="eager"
                decoding="async"
              />
              <span class="eh-preview-scrim" aria-hidden="true" />
            </button>
            <div class="eh-door-body">
              <h2 id="eh-door-world-title">Free Explorer</h2>
              <p class="eh-door-copy">
                Inspect any recorded city in interactive 3D with its governors, policy circuits, messages, and trade routes.
              </p>
              <div class="eh-door-actions">
                <button
                  type="button"
                  class="eh-btn eh-btn--solid"
                  data-testid="eh-browse-worlds"
                  onClick={onBrowseArchive}
                >
                  Browse Recorded Worlds →
                </button>
              </div>
              <details class="eh-samples">
                <summary class="eh-samples-toggle">Featured cities</summary>
                <div class="eh-list" role="group" aria-label="Featured recorded cities">
                  {featured.map((run) => (
                    <button
                      key={run.id}
                      type="button"
                      class="eh-world-row"
                      onClick={() => onOpenWorld(run.id)}
                    >
                      <LabIcon labId={run.labId as ModelLabId} size={15} isDark={isDark} />
                      <span class="eh-world-name">{run.modelShort}</span>
                      <span class="eh-world-meta">
                        {run.agents != null ? `${run.agents} agents` : ""}
                      </span>
                      <span class="eh-row-arrow" aria-hidden="true">→</span>
                    </button>
                  ))}
                </div>
              </details>
            </div>
          </article>

          <article class="eh-door eh-door--research" aria-labelledby="eh-door-research-title">
            <button
              type="button"
              class="eh-door-preview"
              onClick={() => onLaunchResearchExplorer()}
              aria-label="Open synchronized 3D Research Explorer"
            >
              <img
                src={researchPreviewUrl}
                alt="3D policy dependency network inside Research Explorer"
                width="640"
                height="360"
                loading="eager"
                decoding="async"
              />
              <span class="eh-preview-scrim" aria-hidden="true" />
            </button>
            <div class="eh-door-body">
              <h2 id="eh-door-research-title">Research Explorer</h2>
              <p class="eh-door-copy">
                Walk through key empirical findings on a guided 3D stage with synchronized days, lenses, and citations.
              </p>
              <div class="eh-door-actions">
                <button
                  type="button"
                  class="eh-btn eh-btn--outline"
                  data-testid="eh-launch-research"
                  onClick={() => onLaunchResearchExplorer()}
                >
                  Launch Research Explorer →
                </button>
              </div>
              <details class="eh-samples">
                <summary class="eh-samples-toggle">Jump to a finding</summary>
                <div class="eh-list" role="group" aria-label="Guided research topics">
                  {GUIDED_TOPICS.map((topic) => (
                    <button
                      key={topic.id}
                      type="button"
                      class="eh-topic-row"
                      onClick={() => onLaunchResearchExplorer(topic.id)}
                    >
                      <span class="eh-topic-copy">
                        <span class="eh-topic-title">{topic.title}</span>
                        <span class="eh-topic-sub">{topic.sub}</span>
                      </span>
                      <span class="eh-row-arrow" aria-hidden="true">→</span>
                    </button>
                  ))}
                </div>
              </details>
            </div>
          </article>
        </div>

        <footer class="eh-foot">
          <a href={screenHref("research")}>Editorial Research</a>
          <a href={screenHref("bench")}>Headcount Bench</a>
          <a href={screenHref("data")}>Open Data Archive</a>
        </footer>
      </div>
    </section>
  );
}
