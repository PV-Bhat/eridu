import { resolvePublicUrl } from "../../../public-url";
import { GUIDE_COPY } from "../copy";

export function ClosingChapter() {
  return (
    <section class="guide-closing" aria-label="Open ERiDU closing">
      <div class="guide-sunrise-stage">
        {/* Authentic pure-white ERiDU sun-mark rising behind the Roman waterfront silhouette */}
        <div class="guide-closing-horizon" aria-hidden="true">
          <div class="guide-closing-corona" />
          <span class="guide-closing-sun" />
          <img
            class="guide-closing-skyline"
            src={resolvePublicUrl("/brand/hero-roman-waterfront.svg")}
            alt=""
            loading="lazy"
          />
        </div>
        <div class="guide-closing-waterline" aria-hidden="true" />

        <div class="guide-closing-lockup">
          <span class="guide-closing-wordmark" role="img" aria-label="Open ERiDU" />
          <span class="guide-closing-colophon">Open Research Initiative</span>
        </div>
      </div>

      <p class="guide-closing-line">{GUIDE_COPY.closing.line}</p>
      <p class="guide-closing-sub">{GUIDE_COPY.closing.sub}</p>

      <div class="guide-closing-actions">
        <a class="btn is-solid" href="./explore">
          {GUIDE_COPY.closing.explore}
        </a>
        <a class="btn" href="./bench">
          {GUIDE_COPY.closing.bench}
        </a>
        <a class="btn" href="./research">
          {GUIDE_COPY.closing.research}
        </a>
      </div>
    </section>
  );
}
