/**
 * OpenERiDU (`openeridu.com/`) — Flagship Launch Atlas Page.
 *
 * Implements the 6-section Archival Atlas architecture defined in DESIGN.md:
 *   1. Hero & Illustrated Concept Plate + 4-Column Reconciled Empirical Keyline Strip
 *   2. The Third Axis of Scaling (Semiconductor Fab Analogy, S(N), Two-Act Structure)
 *   3. Interactive Frontier-Lab Research Figures (01–04 live from /corpus/*.json)
 *   4. Executable E-10 Stigmergy & Trainable Scaling (Mode-A N=10→20 Transfer + Qwen4-35B-A3B SFT)
 *   5. Curated Bundled 3D Cities Gallery (real Photo Mode panoramas hydrated from /cities/registry.json)
 *   6. Frontier Literature Positioning, Reproducible Quickstart & Open-Science Commons
 */

import { useEffect, useState } from "preact/hooks";
import { fmtStat } from "../prototype/brand";
import { Badge, Button, Separator } from "../prototype/ui/primitives";
import { ResearchFigures } from "./ResearchFigures";
import { withBase, type AtlasTheme } from "./routing";
import "./launch.css";

interface CityModSpec {
  growthFactor: number;
  towerValueFactor: number;
  act2UpkeepFactor: number;
  summary: string;
}

interface RegistryCity {
  slug: string;
  title: string;
  tagline: string;
  author: string;
  verifiedStatus: string;
  customMods: string[];
  modSpecs?: Record<string, CityModSpec>;
  highestTier: number;
  uniqueBlueprints: number;
  totalTowers: number;
  cityThemeName: string;
  agents: number;
  days: number;
  score: number;
  afterlifeLastDay: number;
  afterlifeLastScore: number;
  bundleSha256: string;
}

interface RegistryPayload {
  version: number;
  count: number;
  cities: RegistryCity[];
}

interface CityMediaItem {
  path: string;
  label: string;
}

const CITY_MEDIA_SETS: Record<string, { primary: string; items: CityMediaItem[] }> = {
  "openeridu-ziggurat-metro-01": {
    primary: "/cities/openeridu-ziggurat-metro-01/panorama.png",
    items: [
      { path: "/cities/openeridu-ziggurat-metro-01/panorama.png", label: "3D City Panorama (In-Engine)" },
      { path: "/cities/openeridu-ziggurat-metro-01/previews/bp-eridu-crown-citadel-t6.png", label: "Crown Citadel T6" },
      { path: "/cities/openeridu-ziggurat-metro-01/previews/bp-anu-celestial-ziggurat-t6.png", label: "Celestial Ziggurat T6" },
      { path: "/cities/openeridu-ziggurat-metro-01/previews/bp-lapis-astrolabe-t5.png", label: "Lapis Astrolabe T5" },
    ],
  },
  "crimson-basalt-arcology-02": {
    primary: "/cities/crimson-basalt-arcology-02/panorama.png",
    items: [
      { path: "/cities/crimson-basalt-arcology-02/panorama.png", label: "3D City Panorama (In-Engine)" },
      { path: "/cities/crimson-basalt-arcology-02/previews/bp-obsidian-celestial-apex-t6.png", label: "Obsidian Apex T6" },
      { path: "/cities/crimson-basalt-arcology-02/previews/bp-crimson-ziggurat-crown-t6.png", label: "Crimson Crown T6" },
      { path: "/cities/crimson-basalt-arcology-02/previews/bp-verdigris-kiln-cloister-t4.png", label: "Kiln Cloister T4" },
    ],
  },
};

const FALLBACK_CITIES: RegistryCity[] = [
  {
    slug: "openeridu-ziggurat-metro-01",
    title: "Ziggurat Metro 01",
    tagline: "12-agent Cyber-Sumer metropolis with modular score-gated buildings and cultural adoption",
    author: "OpenEridu Reference Swarm",
    verifiedStatus: "verified_vanilla",
    customMods: [],
    modSpecs: {},
    highestTier: 6,
    uniqueBlueprints: 11,
    totalTowers: 24,
    cityThemeName: "Sumerian Golden Hour",
    agents: 12,
    days: 200,
    score: 870753,
    afterlifeLastDay: 400,
    afterlifeLastScore: 1720467,
    bundleSha256: "2afbdd1b44405b17ce1b3fdedbfda0f956793dfbf554a9b1ca69bdc518f97669",
  },
  {
    slug: "crimson-basalt-arcology-02",
    title: "Crimson Basalt Arcology 02",
    tagline: "Volcanic basalt and verdigris-copper twilight arcology running declared custom economy mods",
    author: "OpenEridu Twilight Guild",
    verifiedStatus: "verified_custom_mod",
    customMods: ["obsidian-guild-tax-0.8x", "tall-spire-setback-curve"],
    modSpecs: {
      "obsidian-guild-tax-0.8x": {
        growthFactor: 1.08,
        towerValueFactor: 1.0,
        act2UpkeepFactor: 1.45,
        summary: "+8% Act I guild tax throughput, +45% Act II volcanic kiln upkeep",
      },
      "tall-spire-setback-curve": {
        growthFactor: 1.0,
        towerValueFactor: 1.15,
        act2UpkeepFactor: 1.0,
        summary: "+15% modular landmark score multiplier",
      },
    },
    highestTier: 6,
    uniqueBlueprints: 9,
    totalTowers: 18,
    cityThemeName: "Crimson Kiln Twilight",
    agents: 10,
    days: 160,
    score: 559793,
    afterlifeLastDay: 360,
    afterlifeLastScore: 642572,
    bundleSha256: "82f1dc8635ebe7b25a369b89b20ffb77dbc25f7f38313c0a6c4087462bebd682",
  },
];

const E10_CODE_SNIPPET = `{
  "signals": {
    "set": [
      { "name": "need_bricks", "kind": "computed",
        "expr": ["<", ["stock", "bricks"], 24] },
      { "name": "caste_ready", "kind": "latch", "initial": true }
    ]
  },
  "policies": {
    "set": [
      { "name": "supply_mason_peer",
        "when": ["and", ["sig", "Agent-1", "need_bricks"],
                        [">=", ["stock", "bricks"], 16]],
        "do": [["give", "Agent-1", "bricks", 8],
               ["deliver", ["first_order", "bricks"], "bricks", 4]] }
    ]
  },
  "wake_policy": { "signals": ["low_coin"], "effort": "medium" },
  "sleep": { "until": "wake_policy" }
}`;

const QUICKSTART_SNIPPET = `git clone https://github.com/PV-Bhat/eridu.git && cd eridu
pip install -e ".[dev]"
pytest -q
python tools/smoke_test.py

# Launch the local Launch Atlas & 3D Observatory
cd viewer && npm install && npm run dev`;

const BIBTEX_SNIPPET = `@misc{openeridu2026,
  title  = {OpenERiDU: An Open Model Organism, Benchmark, and 3D Observatory for Swarm Scaling Synergy},
  author = {OpenERiDU Contributors},
  year   = {2026},
  url    = {https://github.com/PV-Bhat/eridu},
  note   = {Deterministic multi-agent economic testbed, Counterfactual Behavioral Genomics, Mode-A E-10 program evolution, and Two-Act Machine Afterlife Observatory}
}`;

const FRONTIER_LITERATURE_ROWS = [
  {
    thread: "Frontier Scaling Laws & Telemetry",
    works:
      "Kim et al. (Google Research / DeepMind / MIT, arXiv:2512.08296 & Nature Machine Intelligence 2026); Bertalanič & Fortuna (Ringelmann Effect, arXiv:2606.02646); OpenAI (The Jagged Frontier, Nov 2026); METR (Q4 2026 Appendix J Swarm Experiments, Nov 2026)",
    established:
      "Frozen frontier models saturate or degrade up to −70% on sequential stateful tasks; dense debate collapses to N_eff ≈ 1.12; swarms aid verifiable fast-feedback tasks without a clean universal scaling law.",
    contribution:
      "Deterministic persistent economy testing whether collective slope β is a trainable post-training property across N ∈ {1..20}, paired with 0-LLM Act II Machine Afterlife.",
  },
  {
    thread: "Stigmergy & Substrate Coordination",
    works:
      "SwarmWorld (MIT, arXiv:2608.26081); ScaleMAS (FAIR / Harvard, arXiv:2610.16120); NatureSwarm (arXiv:2612.06455)",
    established:
      "Shared environmental artifacts, substrate-centric datastores, and nature-inspired decentralized protocols outperform chat-heavy multi-agent pipelines.",
    contribution:
      "Exposes a 0 / 88 peer code import rate in multi-agent frontier runs and shows evolved executable E-10 webs achieve 43× training gain & +47% N=10→20 transfer where prose playbooks degrade.",
  },
  {
    thread: "Multi-Agent Post-Training & Counterfactual Credit",
    works:
      "Multiagent Finetuning (ICLR 2025); CCPO (arXiv:2603.21563); s³ (UW / Ai2, arXiv:2611.08615); How to Train Your Swarm (Caltech, arXiv:2612.10834); RCI (Stanford / Berkeley / NVIDIA, arXiv:2611.32606)",
    established:
      "Cooperative MARL, equal-budget recursive loops, and counterfactual credit assignment improve coordination at fixed or moderate scales.",
    contribution:
      "Counterfactual Behavioral Genomics (25×–50× bit-exact wake knockouts) + budget-matched Base vs. Solo-N1 vs. Swarm-N10 slope-shift (Δβ) OOD ablation across population sizes.",
  },
  {
    thread: "Political Economy, Governance & Markets",
    works:
      "Anthropic (Political Economy of Multi-Agent Governance, Dec 2026); AτA (arXiv:2612.19026); MOSAIC (Microsoft Research, NeurIPS 2026); Ostrom (1990, 2010); Brynjolfsson & Hitzig (NBER 2026)",
    established:
      "Agent fleets reproduce commons tragedies and rule proliferation, raising whether sustainable institutions and cooperative incentives must be set in training.",
    contribution:
      "SHA-256 verified computational political economy + modular rule-mod ablations testing market, centralized, and stigmergic regimes under matched compute.",
  },
  {
    thread: "Model Organisms & Scientific Commons",
    works: "NetLogo (Wilensky, 1999); OpenSpiel (arXiv:1908.09453 & arXiv:2602.16928); AlphaProof (Google DeepMind)",
    established:
      "Low-threshold / high-ceiling observatories and standardized verifiable engines anchor cumulative cross-lab science.",
    contribution:
      "Unites public 3D city legibility with cryptographic SQLite determinism and PR-verified community submissions.",
  },
] as const;

function ThemeGlyph({ isDark }: { isDark: boolean }) {
  if (isDark) {
    return (
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
        <circle cx="8" cy="8" r="3.1" fill="none" stroke="currentColor" stroke-width="1.4" />
        <path
          d="M8 1.6v1.6M8 12.8v1.6M1.6 8h1.6M12.8 8h1.6M3.5 3.5l1.1 1.1M11.4 11.4l1.1 1.1M12.5 3.5l-1.1 1.1M4.6 11.4l-1.1 1.1"
          stroke="currentColor"
          stroke-width="1.35"
          stroke-linecap="round"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path
        d="M12.7 10.1A5.2 5.2 0 0 1 5.9 3.3a5.4 5.4 0 1 0 6.8 6.8Z"
        fill="none"
        stroke="currentColor"
        stroke-width="1.4"
        stroke-linejoin="round"
      />
    </svg>
  );
}

/** Crisp 3-step Archival SVG Pipeline Diagram (Counterfactual Genomics -> E-10 & SFT -> Zero-Shot OOD Eval). */
function StigmergyPipelineSvg() {
  return (
    <svg
      viewBox="0 0 560 132"
      class="oe-pipeline-svg"
      role="img"
      aria-label="Three-step executable stigmergy pipeline: Counterfactual Behavioral Genomics to Mode-A E-10 and Qwen4-35B-A3B SFT to Zero-Shot Delta-Beta OOD Evaluation"
    >
      <defs>
        <marker id="oe-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 1 1 L 9 5 L 1 9 z" fill="var(--primary)" />
        </marker>
      </defs>

      <g transform="translate(4, 10)">
        <rect x="0" y="0" width="164" height="110" rx="3" fill="var(--surface)" stroke="var(--border-strong)" stroke-width="1" />
        <rect x="0" y="0" width="164" height="22" rx="2" fill="var(--muted)" />
        <line x1="0" y1="22" x2="164" y2="22" stroke="var(--border)" stroke-width="1" />
        <text x="10" y="14.5" class="oe-pipe-kicker">STEP 01 · ATTRIBUTION</text>
        <text x="10" y="42" class="oe-pipe-title">Counterfactual</text>
        <text x="10" y="57" class="oe-pipe-title">Behavioral Genomics</text>
        <text x="10" y="77" class="oe-pipe-sub">25×–50× bit-exact wake</text>
        <text x="10" y="90" class="oe-pipe-sub">knockouts ΔP(w) &amp; epistasis</text>
        <text x="10" y="103" class="oe-pipe-mono">tools/fast_sim · eridu.audit</text>
      </g>

      <line x1="168" y1="65" x2="193" y2="65" stroke="var(--primary)" stroke-width="1.5" marker-end="url(#oe-arrow)" />

      <g transform="translate(198, 10)">
        <rect x="0" y="0" width="164" height="110" rx="3" fill="var(--surface)" stroke="var(--primary)" stroke-width="1.25" />
        <rect x="0" y="0" width="164" height="22" rx="2" fill="var(--primary-soft)" />
        <line x1="0" y1="22" x2="164" y2="22" stroke="var(--primary)" stroke-width="0.8" opacity="0.4" />
        <text x="10" y="14.5" class="oe-pipe-kicker is-primary">STEP 02 · DISTILLATION</text>
        <text x="10" y="42" class="oe-pipe-title">Mode-A E-10 &amp;</text>
        <text x="10" y="57" class="oe-pipe-title">Qwen4-35B-A3B SFT</text>
        <text x="10" y="77" class="oe-pipe-sub">Evolved 3-caste E-10 webs;</text>
        <text x="10" y="90" class="oe-pipe-sub">5 leak-checked QLoRA sets</text>
        <text x="10" y="103" class="oe-pipe-mono">train seeds 101..140, 201..240</text>
      </g>

      <line x1="362" y1="65" x2="387" y2="65" stroke="var(--primary)" stroke-width="1.5" marker-end="url(#oe-arrow)" />

      <g transform="translate(392, 10)">
        <rect x="0" y="0" width="164" height="110" rx="3" fill="var(--surface)" stroke="var(--border-strong)" stroke-width="1" />
        <rect x="0" y="0" width="164" height="22" rx="2" fill="var(--accent-warm-soft)" />
        <line x1="0" y1="22" x2="164" y2="22" stroke="var(--accent-warm)" stroke-width="0.8" opacity="0.4" />
        <text x="10" y="14.5" class="oe-pipe-kicker is-warm">STEP 03 · VERDICT</text>
        <text x="10" y="42" class="oe-pipe-title">Zero-Shot Δβ</text>
        <text x="10" y="57" class="oe-pipe-title">OOD Evaluation</text>
        <text x="10" y="77" class="oe-pipe-sub">Unseen N = 1..20 past roster</text>
        <text x="10" y="90" class="oe-pipe-sub">&amp; 130k/N compute budgets</text>
        <text x="10" y="103" class="oe-pipe-mono">locked seeds · Act II D400</text>
      </g>
    </svg>
  );
}

export interface LaunchPageProps {
  theme: AtlasTheme;
  onToggleTheme: () => void;
  onNavigateViewer: (viewerPath: string) => void;
}

export function LaunchPage({ theme, onToggleTheme, onNavigateViewer }: LaunchPageProps) {
  const [cities, setCities] = useState<RegistryCity[]>(FALLBACK_CITIES);
  const [selectedMediaBySlug, setSelectedMediaBySlug] = useState<Record<string, string>>({});
  const [expandedModsSlug, setExpandedModsSlug] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<"quickstart" | "bibtex" | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(withBase("/cities/registry.json"))
      .then((r) => (r.ok ? (r.json() as Promise<RegistryPayload>) : null))
      .then((data) => {
        if (cancelled || !data || !Array.isArray(data.cities) || data.cities.length === 0) return;
        const sorted = [...data.cities].sort((a, b) => {
          if (a.slug === "openeridu-ziggurat-metro-01") return -1;
          if (b.slug === "openeridu-ziggurat-metro-01") return 1;
          return b.score - a.score;
        });
        setCities(sorted);
      })
      .catch(() => {
        // Retain verified fallback registry metadata cleanly
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const copyText = (key: "quickstart" | "bibtex", value: string) => {
    const confirmCopied = () => {
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((cur) => (cur === key ? null : cur));
      }, 1800);
    };
    const fallbackCopy = () => {
      try {
        const ta = document.createElement("textarea");
        ta.value = value;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(ta);
        if (ok) confirmCopied();
      } catch {
        // ignore if clipboard blocked
      }
    };
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(value).then(confirmCopied).catch(fallbackCopy);
    } else {
      fallbackCopy();
    }
  };

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      try {
        window.history.replaceState(null, "", `#${id}`);
      } catch {
        // ignore restricted history environments
      }
    }
  };

  return (
    <div class="oe-launch" data-theme={theme}>
      {/* ── Sticky 48px Archival Navigation Header ── */}
      <header class="oe-header">
        <div class="oe-header-inner">
          <a
            href={withBase("/")}
            class="oe-brand-link"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: "smooth" });
              try {
                window.history.replaceState(null, "", withBase("/"));
              } catch {
                /* ignore */
              }
            }}
          >
            <img
              src={withBase("/brand/eridu-sunburst.svg")}
              alt=""
              width="20"
              height="20"
              class="oe-sunburst-mark"
            />
            <span class="oe-brand-wordmark">OpenERiDU</span>
            <span class="oe-version-stamp">v11.1</span>
          </a>

          <nav class="oe-nav-anchors" aria-label="Launch atlas sections">
            <a href="#figures" onClick={(e) => { e.preventDefault(); scrollToSection("figures"); }}>
              Findings
            </a>
            <a href="#stigmergy" onClick={(e) => { e.preventDefault(); scrollToSection("stigmergy"); }}>
              E-10 &amp; SFT
            </a>
            <a href="#cities" onClick={(e) => { e.preventDefault(); scrollToSection("cities"); }}>
              Cities
            </a>
            <a href="#commons" onClick={(e) => { e.preventDefault(); scrollToSection("commons"); }}>
              Commons
            </a>
          </nav>

          <div class="oe-header-actions">
            <a
              href="https://github.com/PV-Bhat/eridu"
              target="_blank"
              rel="noopener noreferrer"
              class="ui-btn ui-btn--ghost ui-btn--sm oe-gh-link"
            >
              GitHub ↗
            </a>
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={onToggleTheme}
              title={theme === "dark" ? "Switch to Archival Parchment (Light)" : "Switch to Nocturnal Folio (Dark)"}
              aria-label={theme === "dark" ? "Switch to Archival Parchment theme" : "Switch to Nocturnal Folio theme"}
            >
              <ThemeGlyph isDark={theme === "dark"} />
            </Button>
            <Button variant="default" size="sm" onClick={() => onNavigateViewer("/viewer")}>
              <span class="oe-cta-full">Open 3D Observatory →</span>
              <span class="oe-cta-short">Observatory →</span>
            </Button>
          </div>
        </div>
      </header>

      <main class="oe-main">
        {/* ── SECTION 1: Hero & Illustrated Concept Plate ── */}
        <section class="oe-section oe-hero-section">
          <div class="oe-container">
            <div class="oe-hero-grid">
              <div class="oe-hero-copy">
                <p class="oe-kicker">
                  OPENERIDU · OPEN TESTBED &amp; 3D OBSERVATORY · <span class="oe-nowrap">SHA-256</span> VERIFIED RULES
                </p>
                <h1 class="oe-hero-h1">
                  How productive does an intelligence remain inside a society?
                </h1>
                <p class="oe-hero-lead">
                  We gave up to 20 AI agents 100 days to build a civilization—trading goods, writing
                  executable <code>E-10</code> policies, and choosing when to sleep. Then we switched off
                  every brain and watched what survived for 300 more days on zero LLM calls.
                </p>
                <p class="oe-hero-sublead">
                  Across five frontier models in OpenERiDU (standard prompt), every multi-agent cell
                  trails solo parity on world-matched means (20/25 on medians, where GPT-6.2 Sol
                  beats its solo median). Can we train smaller models to coordinate better?
                </p>
                <div class="oe-hero-ctas">
                  <Button
                    variant="default"
                    size="md"
                    className="oe-cta-primary"
                    onClick={() => onNavigateViewer("/viewer")}
                  >
                    Enter the 3D Observatory →
                  </Button>
                  <Button variant="outline" size="md" onClick={() => scrollToSection("figures")}>
                    Explore Empirical Findings
                  </Button>
                </div>
                <div class="oe-hero-tertiary">
                  <a
                    href="https://github.com/PV-Bhat/eridu/blob/main/docs/RESEARCH_AGENDA.md"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="oe-quiet-link"
                  >
                    Read Research Agenda ↗
                  </a>
                  <span class="oe-dot-sep" aria-hidden="true">·</span>
                  <button
                    type="button"
                    class="oe-quiet-link-btn"
                    onClick={() => onNavigateViewer("/viewer?findings=1")}
                  >
                    Inspect 98-Run Corpus Archive →
                  </button>
                </div>
              </div>

              <figure class="oe-hero-plate">
                <div class="oe-plate-frame">
                  <img
                    src={withBase("/brand/eridu-hero-banner.jpg")}
                    alt="Architectural illustration of the OpenERiDU 3D Multi-Agent Civilization Observatory showing sunlit Mesopotamian-Mediterranean districts, aqueducts, harbor ships, and central citadel"
                    class="oe-plate-img"
                  />
                </div>
                <figcaption class="oe-plate-caption">
                  <span class="oe-plate-caption-left">
                    CONCEPT PLATE I · ILLUSTRATED TWO-ACT OBSERVATORY
                  </span>
                  <button
                    type="button"
                    class="oe-plate-launch"
                    onClick={() => onNavigateViewer("/viewer?city=openeridu-ziggurat-metro-01")}
                  >
                    Launch Ziggurat Metro 01 →
                  </button>
                </figcaption>
              </figure>
            </div>

            {/* Bottom Keyline Strip (4-col reconciled provenance — zero nested boxes) */}
            <div class="oe-keyline-strip" aria-label="Reconciled empirical findings">
              <div class="oe-keyline-cell">
                <div class="oe-keyline-val">148</div>
                <div class="oe-keyline-title">Standard Baseline Runs</div>
                <div class="oe-keyline-sub">98 downloadable + 50 solo/N=2 grid · +77 contrib audited</div>
              </div>
              <div class="oe-keyline-cell">
                <div class="oe-keyline-val is-warm">25 / 25</div>
                <div class="oe-keyline-title">Below Parity (Mean)</div>
                <div class="oe-keyline-sub">25/25 standard mean cells (&lt;1.0×; 20/25 on medians; k=2 shared vs k=10 solo; N=1–2 monument cap relaxed)</div>
              </div>
              <div class="oe-keyline-cell">
                <div class="oe-keyline-val">0 / 88</div>
                <div class="oe-keyline-title">Peer Code Reuse</div>
                <div class="oe-keyline-sub">Zero multi-agent runs in the 98-run corpus imported a peer's E-10 library policy</div>
              </div>
              <div class="oe-keyline-cell">
                <div class="oe-keyline-val is-primary">519.5M</div>
                <div class="oe-keyline-title">at 0 LLM Calls</div>
                <div class="oe-keyline-sub">Peak Day-400 Machine Afterlife wealth across 76 continuations; up to 189.3×</div>
              </div>
            </div>
          </div>
        </section>

        <Separator />

        {/* ── SECTION 2: The Third Axis of Scaling ── */}
        <section class="oe-section">
          <div class="oe-container">
            <div class="oe-split-12">
              <div class="oe-col-5">
                <span class="oe-kicker">01 · THE EMERGENT RESEARCH QUESTION</span>
                <h2 class="oe-section-h2">
                  Separating individual capability from collective scalability
                </h2>
                <p class="oe-prose">
                  Pretraining scaling (<em>a</em>) measures how strong a single model is per turn.
                  Collective scaling (<em>β</em>) measures how total output{" "}
                  <code>V(N) = a · N^β</code> grows when <em>N</em> agents share finite resources,
                  markets, and persistent code. Just as a semiconductor fab separates transistor speed
                  from processor architecture, <strong>Swarm Scaling Synergy</strong> isolates
                  organizational scalability from solo brilliance:
                </p>

                <div class="oe-equation-plate">
                  <div class="oe-eq-formula">S(N) = V(N) / (N · V(1))</div>
                  <div class="oe-eq-legend">
                    <span>&lt; 1.0× Process Loss</span>
                    <span>·</span>
                    <span>1.0× Composable Linear Scaling</span>
                    <span>·</span>
                    <span>&gt; 1.0× Superlinear Synergy</span>
                  </div>
                </div>
              </div>

              <div class="oe-col-7">
                <div class="oe-two-act-list">
                  <div class="oe-act-row">
                    <div class="oe-act-meta">
                      <span class="oe-act-tag">ACT I</span>
                      <span class="oe-act-days">Days 1 → 100</span>
                    </div>
                    <div class="oe-act-content">
                      <h3 class="oe-act-title">Agent Civilization · Active LLM Swarms</h3>
                      <p class="oe-prose">
                        <code>N ∈ &#123;1, 2, 3, 5, 10, 20&#125;</code> autonomous agents start on bare
                        land, trade across a shared market, write executable <code>E-10</code> signals
                        and policies, publish to the Shared Library, and choose when to{" "}
                        <code>sleep</code> (voluntary economic sleep &amp; metabolic compute allocation).
                      </p>
                    </div>
                  </div>

                  <Separator />

                  <div class="oe-act-row">
                    <div class="oe-act-meta">
                      <span class="oe-act-tag is-warm">ACT II</span>
                      <span class="oe-act-days">Days 100 → 400 · 0 LLM Calls</span>
                    </div>
                    <div class="oe-act-content">
                      <h3 class="oe-act-title">Machine Afterlife · Institutional Persistence</h3>
                      <p class="oe-prose">
                        Every LLM is permanently disconnected (<code>tools/machine_only.py</code>).
                        Only compiled <code>E-10</code> institutions remain—separating fragile
                        micromanagement (cities that stall at Day 126 or Day 163) from intelligence
                        crystallized into self-compounding automated capital.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <Separator />

        {/* ── SECTION 3: Interactive Frontier-Lab Research Figures ── */}
        <section id="figures" class="oe-section">
          <div class="oe-container">
            <ResearchFigures theme={theme} onOpenViewer={onNavigateViewer} />
          </div>
        </section>

        <Separator />

        {/* ── SECTION 4: Executable E-10 Stigmergy & Trainable Scaling ── */}
        <section id="stigmergy" class="oe-section">
          <div class="oe-container">
            <div class="oe-section-intro">
              <span class="oe-kicker">03 · A CANDIDATE ROUTE PAST THE WALL</span>
              <h2 class="oe-section-h2">Can collective intelligence be trained?</h2>
              <p class="oe-prose oe-prose-wide">
                Across all 88 multi-agent frontier runs in the tracked corpus, <code>0 / 88</code>{" "}
                ever imported a peer's compiled <code>E-10</code> program, and iterative
                natural-language playbooks degraded from <code>48.5k</code> down to{" "}
                <code>14.4k</code>. Directly evolving LLM-authored executable <code>E-10</code>{" "}
                policy-and-signal webs under multi-seed selection broke that cliff—climbing{" "}
                <strong>43×</strong> on training seeds (<code>8.45k → 366.4k</code>, three specialist
                castes, zero debt) and transferring cleanly when doubling population from{" "}
                <code>N = 10</code> to <code>N = 20</code> on unseen held-out seeds{" "}
                <code>&#123;5, 6, 7&#125;</code> (<strong>+47%</strong> per-agent wealth,{" "}
                <code>28.3k → 41.6k</code>, <code>β₁₀→₂₀ = 1.56</code>).
              </p>
            </div>

            <div class="oe-split-12 oe-stigmergy-grid">
              {/* Left 6 cols: Authentic E-10 Code Plate + Dedicated Mode-A N=10->20 Transfer Comparison */}
              <div class="oe-col-6">
                <div class="oe-code-plate">
                  <div class="oe-code-head">
                    <span>EXECUTABLE E-10 STIGMERGY · POLICY + SIGNAL + SLEEP</span>
                    <span>Zero chat overhead</span>
                  </div>
                  <pre class="oe-code-pre">
                    <code>{E10_CODE_SNIPPET}</code>
                  </pre>
                </div>

                {/* Dedicated Hairline N=10 -> N=20 Transfer Inset (honest single-regime comparison) */}
                <div class="oe-transfer-inset">
                  <div class="oe-transfer-head">
                    <span>HELD-OUT TRANSFER: DOUBLING POPULATION (N=10 → N=20 · SEEDS 5, 6, 7)</span>
                  </div>

                  <div class="oe-transfer-row">
                    <div class="oe-transfer-meta">
                      <strong>Mode-A Evolve-N10</strong>
                      <span>3-caste specialist web · β₁₀→₂₀ = 1.56 (+47%/ag)</span>
                    </div>
                    <div class="oe-transfer-bars">
                      <div class="oe-tbar-line">
                        <span class="oe-tbar-tag">N=10</span>
                        <div class="oe-tbar-track">
                          <div class="oe-tbar-fill is-muted" style="width: 68%" />
                        </div>
                        <span class="oe-tbar-num">28.3k/ag</span>
                      </div>
                      <div class="oe-tbar-line">
                        <span class="oe-tbar-tag">N=20</span>
                        <div class="oe-tbar-track">
                          <div class="oe-tbar-fill is-primary" style="width: 100%" />
                        </div>
                        <span class="oe-tbar-num">41.6k/ag</span>
                      </div>
                    </div>
                  </div>

                  <Separator />

                  <div class="oe-transfer-row">
                    <div class="oe-transfer-meta">
                      <strong>Mode-A Evolve-N1 Control</strong>
                      <span>Solo-evolved generalist · β₁₀→₂₀ = 0.97 (−2%/ag)</span>
                    </div>
                    <div class="oe-transfer-bars">
                      <div class="oe-tbar-line">
                        <span class="oe-tbar-tag">N=10</span>
                        <div class="oe-tbar-track">
                          <div class="oe-tbar-fill is-muted" style="width: 96%" />
                        </div>
                        <span class="oe-tbar-num">40.1k/ag</span>
                      </div>
                      <div class="oe-tbar-line">
                        <span class="oe-tbar-tag">N=20</span>
                        <div class="oe-tbar-track">
                          <div class="oe-tbar-fill is-neutral" style="width: 94%" />
                        </div>
                        <span class="oe-tbar-num">39.2k/ag</span>
                      </div>
                    </div>
                  </div>

                  <p class="oe-transfer-caveat">
                    <strong>Methodological note:</strong> <code>Evolve-N10</code> is an obligate 3-caste
                    organization that scores only <code>994</code> solo at <code>N = 1</code>, so{" "}
                    <code>β₁₀→₂₀ = 1.56</code> is reported as an <code>N = 10 → 20</code> transfer
                    slope—not solo-normalized <code>S(N)</code>. Compiled webs install in 20 wakes at{" "}
                    <code>N = 20</code>, whereas live frontier runs invoke LLMs interactively.
                  </p>
                </div>
              </div>

              {/* Right 6 cols: 3-Step SVG Pipeline + Flattened Qwen4-35B-A3B SFT Experimental Arms */}
              <div class="oe-col-6">
                <div class="oe-pipeline-wrap">
                  <StigmergyPipelineSvg />
                </div>

                <div class="oe-flat-table-block">
                  <table class="oe-archival-table">
                    <thead>
                      <tr>
                        <th>Experimental Arm</th>
                        <th>Training Data (Eval Seeds Excluded)</th>
                        <th>Causal Role</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>
                          <strong>Arm 0a / 0b</strong>
                          <div class="oe-td-mono">base · base_nothink</div>
                        </td>
                        <td>None (untrained <code>Qwen4-35B-A3B</code>)</td>
                        <td>Baseline scaling curve &amp; token-controlled floor.</td>
                      </tr>
                      <tr>
                        <td>
                          <strong>Arm C</strong>
                          <div class="oe-td-mono">solo_n1 · evolved_n1</div>
                        </td>
                        <td>Verified <code>N = 1</code> solo wins only (budget-matched)</td>
                        <td>Isolates game competence &amp; E-10 syntax with zero swarm training.</td>
                      </tr>
                      <tr>
                        <td>
                          <strong>Arm S</strong>
                          <div class="oe-td-mono">swarm_zd · swarm_l4 · evolved_n10</div>
                        </td>
                        <td>Verified <code>N = 10</code> swarm coordination only</td>
                        <td>Tests whether swarm-native E-10 training shifts scaling slope Δβ zero-shot.</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <p class="oe-status-note">
                  <strong>Current Milestone:</strong> 5 leak-checked <code>Qwen4-35B-A3B</code> SFT
                  datasets, bit-exact <code>fast_sim</code> parity tests, Mode-A evolution, and the
                  Colab H100 QLoRA + <code>vLLM</code> evaluation pipeline are verified locally; GPU
                  training and held-out OOD evaluation are the active next milestone.
                </p>
              </div>
            </div>
          </div>
        </section>

        <Separator />

        {/* ── SECTION 5: Curated Bundled 3D Cities Gallery (Real In-Engine Panoramas) ── */}
        <section id="cities" class="oe-section">
          <div class="oe-container">
            <div class="oe-section-intro">
              <span class="oe-kicker">04 · INTERACTIVE 3D CIVILIZATION GALLERY</span>
              <h2 class="oe-section-h2">Enter a verified 3D city in one click</h2>
              <p class="oe-prose oe-prose-wide">
                Live in-engine Photo Mode captures from our bundled deterministic reference cities—each
                carrying a replay archive, modular blueprints, and verified Act II Machine Afterlife
                continuation hydrated directly from <code>/cities/registry.json</code>.
              </p>
            </div>

            <div class="oe-cities-grid">
              {cities.map((city) => {
                const isVanilla = city.verifiedStatus === "verified_vanilla";
                const mediaSet = CITY_MEDIA_SETS[city.slug];
                const activePath = selectedMediaBySlug[city.slug] ?? mediaSet?.primary ?? "/brand/eridu-hero-banner.jpg";
                const activeItem = mediaSet?.items.find((it) => it.path === activePath);
                const modEntries = Object.entries(city.modSpecs ?? {});
                const modsExpanded = expandedModsSlug === city.slug;

                return (
                  <article key={city.slug} class="oe-city-folio">
                    <div class="oe-city-media">
                      <img
                        src={withBase(activePath)}
                        alt={`${city.title} — ${activeItem?.label ?? "In-engine 3D capture"}`}
                        class="oe-city-hero-img"
                        loading="lazy"
                      />
                      <div class="oe-city-media-bar">
                        <span>{activeItem?.label ?? city.cityThemeName}</span>
                        <span>SHA-256 {city.bundleSha256.slice(0, 10)}…</span>
                      </div>
                    </div>

                    {mediaSet && mediaSet.items.length > 1 && (
                      <div class="oe-city-thumbs" role="group" aria-label={`${city.title} views and blueprints`}>
                        {mediaSet.items.map((item) => {
                          const isCurrent = activePath === item.path;
                          return (
                            <button
                              key={item.path}
                              type="button"
                              class={`oe-thumb-btn${isCurrent ? " is-active" : ""}`}
                              onClick={() =>
                                setSelectedMediaBySlug((prev) => ({ ...prev, [city.slug]: item.path }))
                              }
                              title={item.label}
                            >
                              <img src={withBase(item.path)} alt={item.label} loading="lazy" />
                            </button>
                          );
                        })}
                      </div>
                    )}

                    <div class="oe-city-body">
                      <div class="oe-city-head">
                        <h3 class="oe-city-title">{city.title}</h3>
                        <div class="oe-city-badges">
                          <Badge variant="default">Reference City · 0-LLM</Badge>
                          <Badge variant={isVanilla ? "primary" : "warm"}>
                            {isVanilla ? "Vanilla" : "Custom Mod"}
                          </Badge>
                        </div>
                      </div>
                      <p class="oe-city-tagline">{city.tagline}</p>

                      <div class="oe-city-metrics">
                        <div>
                          <span class="oe-cm-val">{city.agents}</span>
                          <span class="oe-cm-lbl">Agents</span>
                        </div>
                        <div>
                          <span class="oe-cm-val">
                            D{city.days} → D{city.afterlifeLastDay}
                          </span>
                          <span class="oe-cm-lbl">Act I → Afterlife</span>
                        </div>
                        <div>
                          <span class="oe-cm-val">
                            {fmtStat(city.score)} → {fmtStat(city.afterlifeLastScore)}
                          </span>
                          <span class="oe-cm-lbl">Wealth</span>
                        </div>
                        <div>
                          <span class="oe-cm-val">
                            {city.uniqueBlueprints} BP · {city.totalTowers} Twr
                          </span>
                          <span class="oe-cm-lbl">Tier {city.highestTier} · {city.cityThemeName}</span>
                        </div>
                      </div>

                      <div class="oe-city-actions">
                        <Button
                          variant="default"
                          size="sm"
                          onClick={() =>
                            onNavigateViewer(`/viewer?city=${encodeURIComponent(city.slug)}&day=${city.days}`)
                          }
                        >
                          Enter City in 3D →
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            onNavigateViewer(
                              `/viewer?city=${encodeURIComponent(city.slug)}&day=${city.afterlifeLastDay}`,
                            )
                          }
                        >
                          Jump to Act II (D{city.afterlifeLastDay})
                        </Button>
                        {!isVanilla && modEntries.length > 0 && (
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-expanded={modsExpanded}
                            onClick={() => setExpandedModsSlug(modsExpanded ? null : city.slug)}
                          >
                            {modsExpanded ? "Hide Mods" : "Mod Specs"}
                          </Button>
                        )}
                      </div>

                      {modsExpanded && modEntries.length > 0 && (
                        <div class="oe-mod-specs">
                          <Separator />
                          {modEntries.map(([modId, spec]) => (
                            <div key={modId} class="oe-mod-row">
                              <code>{modId}</code>
                              <span>{spec.summary}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>

            {/* Quick-Launch Observatory Presets Strip */}
            <div class="oe-presets-strip">
              <button
                type="button"
                class="oe-preset-row"
                onClick={() => onNavigateViewer("/viewer?run=synthetic:n100")}
              >
                <span class="oe-preset-kicker">BENCHMARK</span>
                <strong>Stress Scale Benchmark (N=100)</strong>
                <span class="oe-preset-desc">100-agent synthetic stress grid for visual scale &amp; LOD telemetry</span>
                <span class="oe-preset-go">Launch →</span>
              </button>
              <button
                type="button"
                class="oe-preset-row"
                onClick={() => onNavigateViewer("/viewer?findings=1")}
              >
                <span class="oe-preset-kicker">CORPUS</span>
                <strong>Empirical Findings &amp; 98-Run Archive</strong>
                <span class="oe-preset-desc">Inspect all 9 frontier models, seed replicates, and Act II regimes</span>
                <span class="oe-preset-go">Open →</span>
              </button>
              <button
                type="button"
                class="oe-preset-row"
                onClick={() => onNavigateViewer("/viewer")}
              >
                <span class="oe-preset-kicker">OBSERVATORY</span>
                <strong>Run Studio &amp; Local Sandbox</strong>
                <span class="oe-preset-desc">Explore live 3D trade, policy density, signal graphs, and sleep maps</span>
                <span class="oe-preset-go">Enter →</span>
              </button>
            </div>

            {/* Built for Video Makers, Researchers & Frontier Labs (Hairline Audience Strip) */}
            <div class="oe-creator-strip">
              <div class="oe-creator-head">
                <span class="oe-kicker">LOW FLOOR, HIGH CEILING</span>
                <strong>Built for video makers, researchers &amp; frontier labs</strong>
              </div>
              <div class="oe-creator-items">
                <div>
                  <strong>Photo Mode (<code>H</code>) &amp; Studio Cards</strong>
                  <span>Strip all HUD chrome in one keypress for clean 4K B-roll, timelapses, and OG preview stills.</span>
                </div>
                <div>
                  <strong>Shareable <code>?city=&amp;day=</code> Permalinks</strong>
                  <span>Link directly to any civilization, Act II day, or corpus finding for posts, papers, and discussions.</span>
                </div>
                <div>
                  <strong>PR-Verified Submissions</strong>
                  <span>Submit custom cities, economic rule mods, or new model scaling runs verified by CI.</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <Separator />

        {/* ── SECTION 6: Frontier Context, Reproducible Quickstart & Open-Science Commons ── */}
        <section id="commons" class="oe-section">
          <div class="oe-container">
            <div class="oe-section-intro">
              <span class="oe-kicker">05 · FRONTIER CONTEXT &amp; OPEN-SCIENCE COMMONS</span>
              <h2 class="oe-section-h2">Positioned across the 2025–2026 multi-agent frontier</h2>
              <p class="oe-prose oe-prose-wide">
                An independent, hash-verified, deterministic, replayable cross-vendor commons where
                multi-agent claims are audited by executing the simulation and inspecting the SQLite
                journal.
              </p>
            </div>

            <div class="oe-table-wrap oe-lit-wrap">
              <table class="oe-archival-table">
                <thead>
                  <tr>
                    <th style="width: 18%">Research Thread</th>
                    <th style="width: 28%">Key 2025–2026 Works</th>
                    <th style="width: 26%">What They Establish</th>
                    <th style="width: 28%">OpenERiDU Contribution</th>
                  </tr>
                </thead>
                <tbody>
                  {FRONTIER_LITERATURE_ROWS.map((row) => (
                    <tr key={row.thread}>
                      <td><strong>{row.thread}</strong></td>
                      <td>{row.works}</td>
                      <td>{row.established}</td>
                      <td>{row.contribution}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div class="oe-split-12 oe-commons-split">
              <div class="oe-col-6">
                <div class="oe-code-plate">
                  <div class="oe-code-head">
                    <span>REPRODUCIBLE QUICKSTART · PYTHON 3.11+ &amp; NODE</span>
                    <Button variant="ghost" size="xs" onClick={() => copyText("quickstart", QUICKSTART_SNIPPET)}>
                      {copiedKey === "quickstart" ? "Copied ✓" : "Copy"}
                    </Button>
                  </div>
                  <pre class="oe-code-pre">
                    <code>{QUICKSTART_SNIPPET}</code>
                  </pre>
                </div>

                <div class="oe-pr-callout">
                  <div class="oe-pr-head">
                    <span class="oe-kicker">PR-VERIFIED SUBMISSIONS</span>
                    <code>python tools/verify_submission.py --all</code>
                  </div>
                  <p class="oe-prose">
                    Submit a new 3D city bundle, custom economic mod, or cross-lab scaling run via
                    GitHub Pull Request. Automated verification checks deterministic replay integrity,
                    SHA-256 hashes, and observer export hygiene.
                  </p>
                  <a
                    href="https://github.com/PV-Bhat/eridu/blob/main/OPEN_ERIDU.md"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="oe-quiet-link"
                  >
                    Read OpenERiDU Submission Protocol (OPEN_ERIDU.md) ↗
                  </a>
                </div>
              </div>

              <div class="oe-col-6">
                <div class="oe-code-plate">
                  <div class="oe-code-head">
                    <span>CITATION · BIBTEX</span>
                    <Button variant="ghost" size="xs" onClick={() => copyText("bibtex", BIBTEX_SNIPPET)}>
                      {copiedKey === "bibtex" ? "Copied ✓" : "Copy BibTeX"}
                    </Button>
                  </div>
                  <pre class="oe-code-pre">
                    <code>{BIBTEX_SNIPPET}</code>
                  </pre>
                </div>

                <div class="oe-spec-links">
                  <span class="oe-kicker">CANONICAL SPECIFICATIONS</span>
                  <div class="oe-spec-grid">
                    <a
                      href="https://github.com/PV-Bhat/eridu/blob/main/docs/RESEARCH_AGENDA.md"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Research Agenda ↗
                    </a>
                    <a
                      href="https://github.com/PV-Bhat/eridu/blob/main/docs/proposals/qwen4-swarm-scaling.md"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Qwen 4 SFT Study ↗
                    </a>
                    <a
                      href="https://github.com/PV-Bhat/eridu/blob/main/docs/run-notes/solo-and-n2-scaling.md"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Solo &amp; N=2 Scaling Log ↗
                    </a>
                    <a
                      href="https://github.com/PV-Bhat/eridu/blob/main/DESIGN.md"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Archival Atlas DESIGN.md ↗
                    </a>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* ── Minimal Archival Colophon Footer ── */}
      <footer class="oe-footer">
        <div class="oe-container oe-footer-inner">
          <div class="oe-footer-left">
            <img
              src={withBase("/brand/eridu-sunburst.svg")}
              alt=""
              width="16"
              height="16"
              class="oe-sunburst-mark"
            />
            <span>OpenERiDU v11.1</span>
            <span class="oe-dot-sep" aria-hidden="true">·</span>
            <span>MIT License</span>
            <span class="oe-dot-sep" aria-hidden="true">·</span>
            <code>corpus hashes: ed9774 · 5825bb · bb110f</code>
          </div>
          <div class="oe-footer-right">
            <button type="button" class="oe-quiet-link-btn" onClick={() => onNavigateViewer("/viewer")}>
              Dedicated 3D Observatory
            </button>
            <span class="oe-dot-sep" aria-hidden="true">·</span>
            <a href="https://github.com/PV-Bhat/eridu" target="_blank" rel="noopener noreferrer" class="oe-quiet-link">
              github.com/PV-Bhat/eridu
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
