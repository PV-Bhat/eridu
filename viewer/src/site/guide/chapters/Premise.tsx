import { useState } from "preact/hooks";
import { GUIDE_COPY } from "../copy";
import { Beat } from "../parts/Beat";
import { Cutout } from "../parts/Cutout";
import { StopSlider } from "../parts/StopSlider";

export function PremiseChapter({
  openDisclosure,
  toggleDisclosure,
}: {
  openDisclosure: string | null;
  toggleDisclosure: (id: string) => void;
}) {
  const [stopIdx, setStopIdx] = useState(0);
  const stop = GUIDE_COPY.premise.stops[stopIdx] ?? GUIDE_COPY.premise.stops[0];
  const isAct2 = stop.day > 100;
  const isDay100 = stop.day >= 100;

  return (
    <Beat
      id="premise"
      num="01 / PREMISE"
      headline={GUIDE_COPY.premise.headline}
      consequence={stop.consequence}
      disclosureLabel={GUIDE_COPY.premise.scoreDisclosure}
      disclosureOpen={openDisclosure === "score"}
      onToggleDisclosure={() => toggleDisclosure("score")}
      disclosureContent={
        <div>
          <p class="g-mono" style={{ margin: "0 0 8px", color: "var(--g-ink)", fontWeight: 500 }}>
            {GUIDE_COPY.premise.scoreFormula}
          </p>
          <p style={{ margin: 0 }}>{GUIDE_COPY.premise.scoreExplain}</p>
        </div>
      }
      footnote={GUIDE_COPY.premise.footnote}
      bridge={GUIDE_COPY.premise.bridge}
      controls={
        <StopSlider
          label="Timeline stage"
          stops={GUIDE_COPY.premise.stops.map((s) => ({ value: s.day, label: s.label }))}
          index={stopIdx}
          onChange={setStopIdx}
          valueText={`${stop.label}: ${stop.tag}`}
        />
      }
    >
      <div class="g-premise-stage">
        <div class="g-premise-lockup">
          <span class="g-premise-wordmark" role="img" aria-label="Project ERiDU" />
          <span class="g-premise-caption">Deterministic Environment</span>
        </div>

        <div class={`g-premise-emblem ${isAct2 ? "is-off" : ""}`}>
          <img src="./icons/agents/agent-01.webp" alt="Governor emblem" width="44" height="44" />
          <span class="g-premise-badge">
            {isAct2 ? "AI models switched off · policies still running" : `Agent-1 · ${stop.tag}`}
          </span>
        </div>

        <div class="g-premise-estate">
          <Cutout model="house-1" alt="Level 1 Roman house" width={118} eager />
          <Cutout model="farm" alt="Farm extractor" width={132} eager />
          <Cutout model="bakery" alt="Bakery processor" width={132} eager />
          {isDay100 && <Cutout model="house-3" alt="Upgraded Level 3 house" width={128} />}
          {isDay100 && <Cutout model="castle-3" alt="Completed Sovereign Citadel" width={144} />}
        </div>

        <div class="g-premise-track" aria-hidden="true">
          <img class="g-premise-barge" src="./guide/models/barge.webp" alt="" />
        </div>
      </div>
    </Beat>
  );
}
