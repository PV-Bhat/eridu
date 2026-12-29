import { useEffect, useState } from "preact/hooks";
import { resolvePublicUrl } from "../../public-url";
import "./guide.css";
import { GUIDE_CHAPTERS, GUIDE_COPY } from "./copy";
import { CastleChapter } from "./chapters/Castle";
import { ClosingChapter } from "./chapters/Closing";
import { EconomyChapter } from "./chapters/Economy";
import { ExplorerChapter } from "./chapters/Explorer";
import { HeadcountChapter } from "./chapters/Headcount";
import { PoliciesChapter } from "./chapters/Policies";
import { PremiseChapter } from "./chapters/Premise";

export function GuidePage() {
  const [openDisclosure, setOpenDisclosure] = useState<string | null>(null);
  const [motionPaused, setMotionPaused] = useState(false);
  const [activeId, setActiveId] = useState<string>("premise");

  const toggleDisclosure = (id: string) => {
    setOpenDisclosure((prev) => (prev === id ? null : id));
  };

  useEffect(() => {
    const ids = GUIDE_CHAPTERS.map((c) => c.id);
    const els = ids.map((id) => document.getElementById(id)).filter((el): el is HTMLElement => el !== null);
    if (!els.length || typeof IntersectionObserver === "undefined") return;
    const visible = new Set<string>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) visible.add(e.target.id);
          else visible.delete(e.target.id);
        }
        const firstVisible = ids.find((id) => visible.has(id));
        if (firstVisible) {
          setActiveId(firstVisible);
          const link = document.querySelector<HTMLElement>(`.guide-rail-link[href="#${firstVisible}"]`);
          link?.scrollIntoView({ block: "nearest", inline: "center" });
        }
      },
      { rootMargin: "-20% 0px -65% 0px", threshold: 0 },
    );
    for (const el of els) io.observe(el);
    return () => io.disconnect();
  }, []);

  const brandVars = {
    "--g-sun-url": `url("${resolvePublicUrl("/brand/open-eridu-sun-mark.svg")}")`,
    "--g-wordmark-url": `url("${resolvePublicUrl("/brand/open-eridu-logo.svg")}")`,
    "--g-project-url": `url("${resolvePublicUrl("/brand/project-eridu-logo.svg")}")`,
  } as Record<string, string>;

  return (
    <div class="guide-root" data-motion={motionPaused ? "paused" : undefined} style={brandVars}>
      <nav class="guide-rail" aria-label="Guide chapters">
        <a href="#guide-top" class="guide-rail-brand" aria-label="Open ERiDU guide top">
          <span class="g-sun-mark is-sm" aria-hidden="true" />
          <span>ERiDU</span>
        </a>
        <div class="guide-rail-links">
          {GUIDE_CHAPTERS.map((c) => (
            <a
              key={c.id}
              href={`#${c.id}`}
              class="guide-rail-link"
              data-active={activeId === c.id ? "true" : undefined}
            >
              <span class="guide-rail-num">{c.num}</span>
              <span>{c.label}</span>
            </a>
          ))}
        </div>
        <button
          type="button"
          class="guide-motion-btn"
          aria-pressed={motionPaused}
          onClick={() => setMotionPaused((v) => !v)}
        >
          {motionPaused ? "Resume motion" : "Pause motion"}
        </button>
      </nav>

      <header class="guide-hero" id="guide-top">
        <div class="guide-inner">
          <div class="guide-brand-crest" aria-hidden="true">
            <span class="g-sun-mark is-crest" />
          </div>
          <p class="guide-eyebrow">{GUIDE_COPY.eyebrow}</p>
          <h1>{GUIDE_COPY.heroTitle}</h1>
          <p class="guide-hero-lead">{GUIDE_COPY.heroLead}</p>
        </div>
      </header>

      <PremiseChapter openDisclosure={openDisclosure} toggleDisclosure={toggleDisclosure} />
      <EconomyChapter openDisclosure={openDisclosure} toggleDisclosure={toggleDisclosure} />
      <CastleChapter openDisclosure={openDisclosure} toggleDisclosure={toggleDisclosure} />
      <PoliciesChapter openDisclosure={openDisclosure} toggleDisclosure={toggleDisclosure} />
      <HeadcountChapter openDisclosure={openDisclosure} toggleDisclosure={toggleDisclosure} />
      <ExplorerChapter openDisclosure={openDisclosure} toggleDisclosure={toggleDisclosure} />
      <ClosingChapter />
    </div>
  );
}
