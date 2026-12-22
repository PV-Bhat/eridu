import { useCallback, useRef } from "preact/hooks";
import { ScreenIcon } from "../assets/icons";
import { CORPUS_FACTS } from "../corpus-facts";
import { SunMark } from "../run-funnel";
import { LabIcon, resolveModelChartStyle } from "../ui/lab-brand";
import {
  FEATURE,
  OPEN_ERIDU_IDENTITY,
  SOLO_EQUIVALENT_N20,
  VERSION,
} from "./platform-manifest";
import type { Navigate } from "./screens";
import "./open-eridu-landing.css";

export interface OpenCityRunOptions {
  day?: number;
  era?: "act1" | "act2";
  lens?: string;
}

export interface OpenEriduLandingProps {
  open: boolean;
  navigate: Navigate;
  atlas: () => void;
  liveStat?: string;
  poolTotal?: number;
  onOpenCityRun?: (runId: string, opts?: OpenCityRunOptions) => void;
  onDiveWorld?: (runId: string) => void;
  onSelectWorld?: (runId: string) => void;
  onWatchEpisode?: () => void;
  onOpenFindings?: (figure?: number | null) => void;
  onOpenExports?: () => void;
  onOpenStudio?: () => void;
}

interface VerifiedFindingSpec {
  id: string;
  index: string;
  stat: string;
  statUnit: string;
  title: string;
  body: string;
  ctaLabel: string;
  runId: string;
  opts: OpenCityRunOptions;
  secondaryCta?: {
    label: string;
    runId: string;
    opts: OpenCityRunOptions;
  };
}

const VERIFIED_FINDINGS: readonly VerifiedFindingSpec[] = [
  {
    id: "solo-equivalent",
    index: "01",
    stat: "16.8 / 1.4",
    statUnit: "solo-equivalent out of 20",
    title: "Twenty agents averaged 1.4 to 16.8 on matched seeds",
    body: "Twenty agents averaged the work of 1.4 to 16.8 on matched seeds. Two single Hydrogen runs passed 20 (21.2 and 22.0 against the 10-run solo mean), and nine individual runs across all team sizes beat parity, but 0 of 25 team-size averages reached parity. A deterministic bot scales 1.05x to 1.07x per agent.",
    ctaLabel: "See 22.0 Hydrogen run →",
    runId: "hydrogen-castle-n20-06",
    opts: { day: 100, era: "act1", lens: "city" },
  },
  {
    id: "soloist-vs-teammate",
    index: "02",
    stat: "2.64M vs 1.80M",
    statUnit: "solo mean vs 10-agent total",
    title: "The best soloist is not the best teammate",
    body: "GPT-6.2 Astra averages 2.64M alone across 10 solo runs, yet its two 10-agent cities averaged 1.80M total. Ten Astras averaged less than one Astra alone (two cities).",
    ctaLabel: "See it in Project ERiDU →",
    runId: "astra-castle-n10-01",
    opts: { day: 100, era: "act1", lens: "city" },
  },
  {
    id: "after-ai-switched-off",
    index: "03",
    stat: "12 / 179",
    statUnit: "sped up · peak 189.3x",
    title: "Most cities kept growing after AI switched off, few sped up",
    body: "Only 12 of 179 continuations accelerated (all Astra or Sol, peaking at 189.3x on astra-castle-n3-02 on 107 wakes). Another 136 grew steadily, 26 slowed, 4 flatlined, and 1 went backwards.",
    ctaLabel: "See 189.3x peak →",
    runId: "astra-castle-n3-02",
    opts: { day: 400, era: "act2", lens: "score" },
    secondaryCta: {
      label: "See D129 reversal →",
      runId: "neon-solo-01-b",
      opts: { day: 129, era: "act2", lens: "score" },
    },
  },
  {
    id: "behind-won",
    index: "04",
    stat: "Day 167",
    statUnit: "overtake · finished 64% ahead",
    title: "The city that was behind won",
    body: "astra-castle-n20-02 trailed its twin n20-01 by 2.7M on Day 100 (11.05M vs 13.78M), overtook on Day 167, and finished 64% ahead (851.68M vs 519.49M) after zero LLM calls.",
    ctaLabel: "See it in Project ERiDU →",
    runId: "astra-castle-n20-02",
    opts: { day: 167, era: "act2", lens: "score" },
  },
  {
    id: "zero-foreign-imports",
    index: "05",
    stat: "0 / 3,244",
    statUnit: "unprompted peer code imports",
    title: "Agents never borrowed each other's code unprompted",
    body: "Shared policies appeared in 3,244 wake prompts across 147 unguided runs with zero foreign imports until agents were explicitly instructed to adopt peer work.",
    ctaLabel: "See it in Project ERiDU →",
    runId: "astra-castle-n20-02",
    opts: { day: 45, era: "act1", lens: "policies" },
  },
];

interface IntegrityProofSpec {
  id: string;
  tag: string;
  title: string;
  body: string;
}

const BENCHMARK_PROOFS: readonly IntegrityProofSpec[] = [
  {
    id: "deterministic",
    tag: "01 · Auditability",
    title: "Deterministic & Tamper-Evident",
    body: "Non-spatial Python economic engine with cryptographic rules_sha256 fingerprinting and a replay auditor (eridu/audit.py) that re-runs each game from its accepted replies and checks it against the journal.",
  },
  {
    id: "contamination",
    tag: "02 · Contamination Resistance",
    title: "Contamination-Resistant",
    body: "No static multiple-choice answers to memorize. Agents must coordinate across 100 days of scarce goods and live market pressure, then survive 300 autonomous days with zero LLM calls.",
  },
  {
    id: "ceiling",
    tag: "03 · Frontier Headroom",
    title: "Unsaturated Frontier Ceiling",
    body: "0 of 25 standard-instruction frontier averages reach 1.0x solo parity, and 0 of 3,244 unguided wakes reuse peer code.",
  },
  {
    id: "limits",
    tag: "04 · Epistemic Honesty",
    title: "Honest Limits & Scaling Roadmap",
    body: "Exploratory benchmark: most standard multi-agent cells use k=2 matched seeds vs k=10 solo. These averages are means. On medians, GPT-6.2 Sol passes parity at all five team sizes. Nine individual standard runs beat parity (including two 20-agent Hydrogen cities at 21.2 and 22.0), and cooperative framing (n=50) pushes Hydrogen past 1.0x in single runs, while 0 of 25 standard team-size means reach parity. Evolved strategies are excluded from blind frontier curves.",
  },
];

export function OpenEriduLanding({
  open,
  navigate,
  atlas,
  liveStat,
  poolTotal,
  onOpenCityRun,
  onDiveWorld,
  onSelectWorld,
  onWatchEpisode,
  onOpenFindings,
  onOpenExports,
  onOpenStudio,
}: OpenEriduLandingProps) {
  const findingsRef = useRef<HTMLElement | null>(null);

  const worldCount = CORPUS_FACTS.totalCompleteRuns;
  const isDark =
    typeof document !== "undefined" && document.documentElement.dataset.theme === "dark";

  const handleWatchEpisode = useCallback(() => {
    if (onWatchEpisode) {
      onWatchEpisode();
      return;
    }
    navigate("watch");
  }, [onWatchEpisode, navigate]);

  const handleOpenFindings = useCallback(
    (figure: number | null = null) => {
      if (onOpenFindings) {
        onOpenFindings(figure);
        return;
      }
      navigate("research");
    },
    [onOpenFindings, navigate],
  );

  const handleOpenCityRun = useCallback(
    (runId: string, opts?: OpenCityRunOptions) => {
      if (onOpenCityRun) {
        onOpenCityRun(runId, opts);
        return;
      }
      if (onDiveWorld) {
        onDiveWorld(runId);
        return;
      }
      if (onSelectWorld) {
        onSelectWorld(runId);
        return;
      }
      atlas();
    },
    [onOpenCityRun, onDiveWorld, onSelectWorld, atlas],
  );

  const handleOpenExports = useCallback(() => {
    if (onOpenExports) {
      onOpenExports();
      return;
    }
    handleOpenFindings(null);
  }, [onOpenExports, handleOpenFindings]);

  const handleOpenStudio = useCallback(() => {
    if (onOpenStudio) {
      onOpenStudio();
      return;
    }
    navigate("studio");
  }, [onOpenStudio, navigate]);

  const scrollToFindings = useCallback(() => {
    findingsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  return (
    <div
      class={"open-eridu-landing home-door" + (open ? "" : " leaving")}
      inert={!open}
      aria-label="Open ERiDU"
      data-testid="open-eridu-landing"
    >
      {/* ── Band 1: Hero over Live 3D City ── */}
      <section class="oel-hero" aria-label="Open ERiDU Overview">
        <div class="oel-hero-inner">
          <div class="oel-folio-card">
            <div class="oel-brand-strip">
              <span class="oel-brand-lockup">
                <SunMark width={22} height={20} className="oel-sun-mark" />
                <span class="oel-brand-name">{OPEN_ERIDU_IDENTITY.platformName}</span>
              </span>
              <span class="oel-mission-badge">{OPEN_ERIDU_IDENTITY.mission}</span>
            </div>

            <div class="oel-showcase-line">
              <span class="oel-showcase-name">{OPEN_ERIDU_IDENTITY.flagshipName}</span>
              <span aria-hidden="true">·</span>
              <span>3D Civilization Observatory &amp; Replay Viewer</span>
            </div>

            <h1 class="oel-headline">{OPEN_ERIDU_IDENTITY.coreQuestion}</h1>

            <p class="oel-setup">
              Project ERiDU is a replay observatory of recorded multi-agent experiments, not live
              agents. Each city ran 100 days of frontier AI decisions, then 300 autonomous days on
              the economic rules those agents left behind.
            </p>

            {liveStat && (
              <p class="oel-live-stat" aria-label="Featured city summary">
                {liveStat}
              </p>
            )}

            <div class="oel-cta-row">
              <button
                type="button"
                class="oel-btn oel-btn--primary"
                onClick={handleWatchEpisode}
                title={`Guided cinematic story: ${FEATURE.title} (${FEATURE.facts})`}
              >
                <ScreenIcon screen="watch" size={17} />
                <span>Watch Episode 1</span>
              </button>
              <button
                type="button"
                class="oel-btn oel-btn--secondary"
                onClick={() => handleOpenFindings(null)}
                title="Open interactive findings, model cards, and corpus figures"
              >
                <ScreenIcon screen="research" size={16} />
                <span>Read Findings</span>
              </button>
              <button
                type="button"
                class="oel-btn oel-btn--secondary"
                onClick={atlas}
                title={`Browse all ${worldCount} recorded cities in Explore`}
              >
                <ScreenIcon screen="explore" size={16} />
                <span>Explore {worldCount} Cities</span>
              </button>
            </div>

            <div class="oel-bench-panel" aria-label="Solo-equivalent benchmark at N equals 20">
              <div class="oel-bench-head">
                <p class="oel-bench-claim">{OPEN_ERIDU_IDENTITY.coreStatement}</p>
                <div class="oel-bench-scale">
                  <span>Teamwork score at 20 agents</span>
                  <span class="oel-bench-target">Perfect team = 20</span>
                </div>
                <p class="oel-bench-explainer">
                  This measures teamwork, not wealth: Astra built the richest city. Only 5 of 9
                  models have solo baselines.
                </p>
              </div>

              <div class="oel-bars" role="group" aria-label="Solo-equivalent work by model">
                {SOLO_EQUIVALENT_N20.map((bar) => {
                  const pct = Math.max(4, Math.min(100, (bar.score / bar.maxScore) * 100));
                  const barColor = resolveModelChartStyle(bar.modelName, bar.labId, isDark).color;
                  return (
                    <button
                      key={bar.id}
                      type="button"
                      class="oel-bar-row"
                      data-run-id={bar.runId}
                      onClick={() =>
                        handleOpenCityRun(bar.runId, { day: 1, era: "act1", lens: "city" })
                      }
                      title={`Open ${bar.modelName} (${bar.runId}) at Day 1`}
                    >
                      <span class="oel-bar-model">
                        <span class="oel-bar-logo" aria-hidden="true">
                          <LabIcon labId={bar.labId} size={14} isDark={isDark} />
                        </span>
                        <span class="oel-bar-name-wrap">
                          <span class="oel-bar-name">{bar.modelName}</span>
                          {bar.note && <span class="oel-bar-note">{bar.note}</span>}
                        </span>
                      </span>

                      <span class="oel-bar-track" aria-hidden="true">
                        <span
                          class="oel-bar-fill"
                          style={{ width: `${pct.toFixed(1)}%`, backgroundColor: barColor }}
                        />
                        <span class="oel-bar-parity" />
                      </span>

                      <span class="oel-bar-val">{bar.score.toFixed(1)}</span>
                    </button>
                  );
                })}
              </div>

              <p class="oel-bench-foot">
                Click any model to step into its 20-agent city at Day 1. Episode 1 ({FEATURE.facts}).
              </p>
            </div>
          </div>

          <div class="oel-scroll-row">
            <button
              type="button"
              class="oel-scroll-cue"
              onClick={scrollToFindings}
              aria-label="Scroll down to findings, mission, and benchmark brief"
            >
              <span>Scroll for findings, mission &amp; benchmark brief</span>
              <span class="oel-scroll-arrow" aria-hidden="true">
                ↓
              </span>
            </button>
          </div>
        </div>
      </section>

      {/* ── Solid Archival Editorial Surface Below the Fold ── */}
      <div class="oel-editorial-body">
        {/* ── Band 2: Five Verified Findings ── */}
        <section
          ref={findingsRef}
          id="oel-findings"
          class="oel-band"
          aria-labelledby="oel-findings-title"
        >
          <div class="oel-container">
            <header class="oel-band-head">
              <span class="oel-eyebrow">
                Corpus Findings · {CORPUS_FACTS.totalCompleteRuns} Complete Worlds
              </span>
              <h2 id="oel-findings-title" class="oel-band-title">
                Five findings from {CORPUS_FACTS.totalCompleteRuns} recorded civilizations
              </h2>
              <p class="oel-band-lead">
                Every number below is computed directly from deterministic simulation logs across{" "}
                {CORPUS_FACTS.labCount} frontier labs and {CORPUS_FACTS.modelCount} models. Click
                any finding to inspect the exact city, day, and lens in 3D.
              </p>
            </header>

            <div class="oel-findings-grid">
              {VERIFIED_FINDINGS.map((item, idx) => (
                <article
                  key={item.id}
                  class={"oel-finding-card" + (idx < 2 ? " is-wide" : "")}
                >
                  <div class="oel-finding-top">
                    <span class="oel-finding-num">{item.index}</span>
                    <div class="oel-finding-stat-box">
                      <span class="oel-finding-stat">{item.stat}</span>
                      <span class="oel-finding-unit">{item.statUnit}</span>
                    </div>
                  </div>
                  <h3 class="oel-finding-title">{item.title}</h3>
                  <p class="oel-finding-body">{item.body}</p>
                  <div class="oel-finding-actions">
                    <button
                      type="button"
                      class="oel-link-btn"
                      onClick={() => handleOpenCityRun(item.runId, item.opts)}
                    >
                      {item.ctaLabel}
                    </button>
                    {item.secondaryCta && (
                      <button
                        type="button"
                        class="oel-link-btn oel-link-btn--subtle"
                        onClick={() =>
                          handleOpenCityRun(item.secondaryCta!.runId, item.secondaryCta!.opts)
                        }
                      >
                        {item.secondaryCta.label}
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* ── Band 3: Why Swarms Matter ── */}
        <section class="oel-band oel-band--ruled" aria-labelledby="oel-mission-title">
          <div class="oel-container">
            <div class="oel-mission-grid">
              <div class="oel-mission-copy">
                <span class="oel-eyebrow">Research Agenda · Collective Intelligence</span>
                <h2 id="oel-mission-title" class="oel-band-title">
                  Why swarms matter: one monolithic model or collective intelligence for everyone
                </h2>
                <p>
                  If intelligence only scales inside a single monolithic model owned by one lab,
                  economic and scientific agency concentrates in one place. A healthier future
                  depends on democratized swarms: smaller, accessible models that divide labor,
                  negotiate scarce resources, share verifiable tools, and compound each other's
                  work.
                </p>
                <p>
                  Today, multi-agent coordination is mostly invisible. Benchmarks score lone models
                  on static quizzes while real coordination failures happen across dozens of turns,
                  broken handoffs, and unwritten norms.{" "}
                  <strong>Swarm observability is missing public infrastructure.</strong> Open ERiDU
                  exists to make collective failure modes legible, reproducible, and open to study.
                </p>
              </div>

              <div class="oel-architecture-ledger" aria-label="Platform and flagship implementation">
                <div class="oel-ledger-block">
                  <div class="oel-ledger-head">
                    <span class="oel-ledger-role">Platform &amp; Research Agenda</span>
                    <span class="oel-ledger-tag">openeridu.com</span>
                  </div>
                  <h3>{OPEN_ERIDU_IDENTITY.platformName}</h3>
                  <p>
                    The open scientific initiative dedicated to studying and democratizing
                    collective intelligence: standardized multi-agent benchmarks, public replay
                    corpora, reproducible evaluation protocols, and transparent failure analysis.
                  </p>
                </div>

                <div class="oel-ledger-rule" />

                <div class="oel-ledger-block">
                  <div class="oel-ledger-head">
                    <span class="oel-ledger-role">Flagship Implementation</span>
                    <span class="oel-ledger-tag">{VERSION}</span>
                  </div>
                  <h3>{OPEN_ERIDU_IDENTITY.flagshipName}</h3>
                  <p>
                    The 3D Civilization Observatory, deterministic economic simulation engine,
                    interactive replay viewer, and Creator Studio built to inspect how AI agents
                    govern, trade, automate policies, and endure after inference stops.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ── Band 4: Frontier Benchmark Integrity & Research Collaboration Brief ── */}
        <section class="oel-band oel-band--ruled" aria-labelledby="oel-brief-title">
          <div class="oel-container">
            <header class="oel-band-head">
              <span class="oel-eyebrow">
                Benchmark Integrity · Frontier Labs, Researchers &amp; Benchmark Funders
              </span>
              <h2 id="oel-brief-title" class="oel-band-title">
                A contamination-resistant testbed for multi-agent scaling
              </h2>
              <p class="oel-band-lead">
                Designed for frontier labs, academic groups, and independent benchmark programs
                seeking high-signal, unsaturated evaluation of long-horizon coordination.
              </p>
            </header>

            <div class="oel-proof-grid">
              {BENCHMARK_PROOFS.map((proof) => (
                <article key={proof.id} class="oel-proof-card">
                  <span class="oel-proof-tag">{proof.tag}</span>
                  <h3 class="oel-proof-title">{proof.title}</h3>
                  <p class="oel-proof-body">{proof.body}</p>
                </article>
              ))}
            </div>

            <div class="oel-brief-actions">
              <a
                href="https://github.com/PV-Bhat/eridu"
                target="_blank"
                rel="noopener noreferrer"
                class="oel-btn oel-btn--primary"
              >
                <span>Code and data</span>
              </a>
              <a
                href="https://pruthvibhat.com/contact"
                target="_blank"
                rel="noopener noreferrer"
                class="oel-btn oel-btn--secondary"
              >
                <span>Contact</span>
              </a>
              <button
                type="button"
                class="oel-btn oel-btn--secondary"
                onClick={() => handleOpenFindings(null)}
              >
                <ScreenIcon screen="research" size={16} />
                <span>Open Interactive Findings</span>
              </button>
              <button
                type="button"
                class="oel-btn oel-btn--secondary"
                onClick={handleOpenExports}
              >
                <span>Export CSV / JSON / BibTeX</span>
              </button>
              <button
                type="button"
                class="oel-btn oel-btn--secondary"
                onClick={handleOpenStudio}
              >
                <ScreenIcon screen="studio" size={16} />
                <span>Creator &amp; Video Studio</span>
              </button>
            </div>
          </div>
        </section>

        <footer class="oel-footer">
          <div class="oel-container oel-footer-inner">
            <div class="oel-footer-brand">
              <SunMark width={16} height={15} className="oel-sun-mark" />
              <span>
                <strong>{OPEN_ERIDU_IDENTITY.platformName}</strong> ·{" "}
                {OPEN_ERIDU_IDENTITY.flagshipName}
              </span>
              <span class="oel-footer-ver">{VERSION}</span>
            </div>
            <div class="oel-footer-right">
              <nav class="oel-footer-links" aria-label="Public links">
                <a
                  href="https://github.com/PV-Bhat/eridu"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Code &amp; data
                </a>
                <span aria-hidden="true">·</span>
                <a
                  href="https://pruthvibhat.com/contact"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Contact
                </a>
              </nav>
              <p class="oel-footer-note">
                Use any footage or chart with a link back to{" "}
                <a href={OPEN_ERIDU_IDENTITY.canonicalUrl} target="_blank" rel="noopener noreferrer">
                  openeridu.com
                </a>
                .
              </p>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}

export default OpenEriduLanding;
