import { useState } from "preact/hooks";
import { GUIDE_COPY } from "../copy";
import { CASTLE_BILL_PER_AGENT, CASTLE_UNLOCKS } from "../facts";
import { Beat } from "../parts/Beat";
import { Cutout } from "../parts/Cutout";

const DEMO_SEATS = 5;

export function CastleChapter({
  openDisclosure,
  toggleDisclosure,
}: {
  openDisclosure: string | null;
  toggleDisclosure: (id: string) => void;
}) {
  const [castleLevel, setCastleLevel] = useState<0 | 1 | 2 | 3>(1);
  const [selectedId, setSelectedId] = useState<string | null>("guild-hall");

  const unlockedAtLevel = CASTLE_UNLOCKS.filter((u) => u.castleLevel === castleLevel);
  const activeItem =
    CASTLE_UNLOCKS.find((u) => u.id === selectedId && u.castleLevel === castleLevel) ??
    unlockedAtLevel[0] ??
    null;

  const advanceLevel = () => {
    const next = (castleLevel >= 3 ? 0 : castleLevel + 1) as 0 | 1 | 2 | 3;
    setCastleLevel(next);
    const first = CASTLE_UNLOCKS.find((u) => u.castleLevel === next);
    setSelectedId(first ? first.id : null);
  };

  const consequence = activeItem
    ? `${activeItem.name}: ${activeItem.sentence}`
    : GUIDE_COPY.castle.levelSentences[castleLevel];

  return (
    <Beat
      id="castle"
      num="03 / CASTLE & MONUMENTS"
      headline={GUIDE_COPY.castle.headline}
      lead={GUIDE_COPY.castle.lead}
      consequence={consequence}
      disclosureLabel={activeItem ? `Build terms for ${activeItem.name}` : undefined}
      disclosureOpen={openDisclosure === "castle-terms"}
      onToggleDisclosure={() => toggleDisclosure("castle-terms")}
      disclosureContent={
        activeItem && (
          <div>
            <p class="g-mono" style={{ margin: "0 0 6px", color: "var(--g-ink)" }}>
              {activeItem.billSummary}
            </p>
            <p style={{ margin: 0 }}>{activeItem.limitSummary}</p>
          </div>
        )
      }
      footnote={GUIDE_COPY.castle.footnote}
      bridge={GUIDE_COPY.castle.bridge}
      controls={
        <>
          <div class="g-seg" role="group" aria-label="Castle level">
            {([1, 2, 3] as const).map((lv) => (
              <button
                key={lv}
                type="button"
                class="g-seg-btn"
                aria-pressed={castleLevel === lv}
                onClick={() => {
                  setCastleLevel(lv);
                  const first = CASTLE_UNLOCKS.find((u) => u.castleLevel === lv);
                  setSelectedId(first ? first.id : null);
                }}
              >
                Castle L{lv}
              </button>
            ))}
          </div>
          <button type="button" class="g-action-btn" onClick={advanceLevel}>
            {castleLevel < 3 ? `Contribute to Level ${castleLevel + 1}` : "Reset to empty plot"}
          </button>
        </>
      }
    >
      <div class="g-castle-stage">
        <div class="g-castle-hero" key={`castle-${castleLevel}`}>
          {castleLevel === 0 ? (
            <div style={{ opacity: 0.22 }}>
              <Cutout model="castle-1" alt="Unbuilt castle foundation" width={220} />
            </div>
          ) : (
            <Cutout
              model={`castle-${castleLevel}`}
              alt={`Sovereign Citadel Level ${castleLevel}`}
              width={castleLevel === 3 ? 210 : 230}
            />
          )}
          <div class="g-castle-emblems" aria-label="Five contributing agents">
            {[1, 2, 3, 4, 5].map((i) => (
              <img key={i} src={`./icons/agents/agent-0${i}.webp`} alt={`Agent ${i}`} loading="lazy" />
            ))}
          </div>
        </div>

        <div class="g-bill-bar" aria-label="Castle bill per level for 5 agents">
          {CASTLE_BILL_PER_AGENT.map((item) => (
            <div class="g-bill-seg" key={item.good}>
              <div class="g-bill-fill">
                <i style={{ width: castleLevel > 0 ? "100%" : "18%" }} />
              </div>
              <span>{item.qty * DEMO_SEATS} {item.label.toLowerCase()}</span>
            </div>
          ))}
        </div>

        {unlockedAtLevel.length > 0 && (
          <div class="g-unlock-strip" role="tablist" aria-label={`Unlocks at Castle Level ${castleLevel}`}>
            {unlockedAtLevel.map((u) => (
              <button
                key={u.id}
                type="button"
                role="tab"
                aria-selected={activeItem?.id === u.id}
                class="g-unlock-card"
                data-active={activeItem?.id === u.id ? "true" : undefined}
                onClick={() => setSelectedId(u.id)}
              >
                {u.model ? (
                  <img src={`./guide/models/${u.model}.webp`} alt={u.name} loading="lazy" />
                ) : (
                  <div
                    class="g-mono"
                    style={{
                      width: "96px",
                      height: "78px",
                      display: "grid",
                      placeItems: "center",
                      fontSize: "20px",
                      color: "var(--g-accent)",
                    }}
                  >
                    {"</>"}
                  </div>
                )}
                <strong>{u.name}</strong>
                <small>{u.kind}</small>
              </button>
            ))}
          </div>
        )}
      </div>
    </Beat>
  );
}
