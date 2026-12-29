import { useState } from "preact/hooks";
import { GUIDE_COPY } from "../copy";
import { BUILDING_LEVELS, HOUSE_TIERS, SUPPLY_CHAINS, chainMetrics } from "../facts";
import { Beat } from "../parts/Beat";
import { Cutout } from "../parts/Cutout";
import { StopSlider } from "../parts/StopSlider";

export function EconomyChapter({
  openDisclosure,
  toggleDisclosure,
}: {
  openDisclosure: string | null;
  toggleDisclosure: (id: string) => void;
}) {
  const [chainIdx, setChainIdx] = useState(0);
  const [level, setLevel] = useState<1 | 2 | 3>(1);
  const [showAll, setShowAll] = useState(false);
  const [houseIdx, setHouseIdx] = useState(0);

  const chain = SUPPLY_CHAINS[chainIdx] ?? SUPPLY_CHAINS[0]!;
  const stats = chainMetrics(chain, level);
  const lvlInfo = BUILDING_LEVELS[level - 1]!;
  const house = HOUSE_TIERS[houseIdx] ?? HOUSE_TIERS[0]!;

  const chainConsequence =
    chain.id === "wine"
      ? `Level ${level} Winery (unlocks at Castle L2): ${stats.workers} workers turn ${stats.output} grain + ${stats.output} furniture into ${stats.output} wine a day. Value: ${stats.inputVal} becomes ${stats.outputVal}.`
      : `Level ${level} ${chain.extractorName} + ${chain.processorName}: ${stats.workers} workers turn ${stats.output} ${chain.rawLabel.toLowerCase()} into ${stats.output} ${chain.outputLabel.toLowerCase()} each day. Value: ${stats.inputVal} becomes ${stats.outputVal}.`;

  return (
    <>
      <Beat
        id="economy"
        num="02A / BUILDINGS & SUPPLY CHAINS"
        headline={GUIDE_COPY.economy.headline}
        lead={GUIDE_COPY.economy.prompt}
        consequence={chainConsequence}
        disclosureLabel="What does it cost to build?"
        disclosureOpen={openDisclosure === "chain-cost"}
        onToggleDisclosure={() => toggleDisclosure("chain-cost")}
        disclosureContent={
          <div>
            <p style={{ margin: "0 0 6px" }}>
              <strong style={{ color: "var(--g-ink)" }}>Level {level} build/upgrade cost</strong> (slots: {lvlInfo.slots}, output/worker: {lvlInfo.rate}, upkeep: {lvlInfo.upkeep} coin/day when staffed):
            </p>
            <p class="g-mono" style={{ margin: "0 0 4px" }}>
              Extractor: {lvlInfo.extractorCost}
            </p>
            <p class="g-mono" style={{ margin: 0 }}>
              Processor: {lvlInfo.processorCost}
            </p>
          </div>
        }
        footnote={GUIDE_COPY.economy.footnote}
        bridge={GUIDE_COPY.economy.bridge}
        controls={
          <>
            <div class="g-seg" role="group" aria-label="Building level">
              {([1, 2, 3] as const).map((lv) => (
                <button
                  key={lv}
                  type="button"
                  class="g-seg-btn"
                  aria-pressed={level === lv}
                  onClick={() => setLevel(lv)}
                >
                  Level {lv}
                </button>
              ))}
            </div>
            <button
              type="button"
              class="g-action-btn is-ghost"
              aria-pressed={showAll}
              onClick={() => setShowAll((v) => !v)}
            >
              {showAll ? "Focus single chain" : "See all 5 chains"}
            </button>
          </>
        }
      >
        <div class="g-prop-row" role="tablist" aria-label="Supply chains">
          {SUPPLY_CHAINS.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={chainIdx === idx && !showAll}
              class="g-prop-btn"
              data-active={chainIdx === idx && !showAll ? "true" : undefined}
              data-dim={chainIdx !== idx && !showAll ? "true" : undefined}
              onClick={() => {
                setChainIdx(idx);
                setShowAll(false);
              }}
            >
              <img
                src={`./guide/models/res-${item.id === "wine" ? "wine" : item.rawGood}.webp`}
                alt={item.label}
                loading="lazy"
              />
              <span>{item.label}</span>
              <small>{item.castleUnlock ? `Castle L${item.castleUnlock}` : `-> ${item.outputLabel}`}</small>
            </button>
          ))}
        </div>

        {!showAll ? (
          <>
            <div class="g-chain-stage" key={`${chain.id}-${level}`}>
              {chain.extractorId ? (
                <div class="g-chain-node">
                  <Cutout model={chain.extractorId} alt={chain.extractorName!} width={196} />
                  <span class="g-chain-name">{chain.extractorName}</span>
                  <span class="g-chain-sub">{stats.slots} workers · +{stats.output} {chain.rawLabel.toLowerCase()}</span>
                </div>
              ) : (
                <div class="g-chain-node">
                  <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
                    <img src="./guide/models/res-grain.webp" alt="Grain" width="64" height="64" />
                    <span class="g-mono" style={{ fontSize: "20px", color: "var(--g-muted)" }}>+</span>
                    <img src="./guide/models/res-furniture.webp" alt="Furniture" width="64" height="64" />
                  </div>
                  <span class="g-chain-name">Grain + Furniture</span>
                  <span class="g-chain-sub">Inputs from Farm & Joinery</span>
                </div>
              )}

              <div class="g-chain-arrow" aria-hidden="true">
                <img src={`./guide/models/res-${chain.rawGood}.webp`} alt="" />
                <svg viewBox="0 0 48 12" width="48" height="12" fill="none" stroke="var(--g-accent)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
                  <line x1="2" y1="6" x2="44" y2="6" />
                  <polyline points="38,2 44,6 38,10" />
                </svg>
              </div>

              <div class="g-chain-node">
                <Cutout model={chain.processorId} alt={chain.processorName} width={196} />
                <span class="g-chain-name">{chain.processorName}</span>
                <span class="g-chain-sub">{stats.slots} workers · upkeep {lvlInfo.upkeep} coin</span>
              </div>

              <div class="g-chain-arrow" aria-hidden="true">
                <svg viewBox="0 0 48 12" width="48" height="12" fill="none" stroke="var(--g-accent)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
                  <line x1="2" y1="6" x2="44" y2="6" />
                  <polyline points="38,2 44,6 38,10" />
                </svg>
              </div>

              <div class="g-chain-node">
                <img
                  src={`./guide/models/res-${chain.outputGood}.webp`}
                  alt={chain.outputLabel}
                  width="86"
                  height="86"
                  style={{ objectFit: "contain" }}
                />
                <span class="g-chain-name">{chain.outputLabel}</span>
                <span class="g-chain-sub">value {stats.outputVal}</span>
              </div>
            </div>

            <div class="g-metric-row">
              <div class="g-metric">
                <span class="g-metric-label">Workers</span>
                <span class="g-metric-val">{stats.workers}</span>
              </div>
              <div class="g-metric">
                <span class="g-metric-label">Daily output</span>
                <span class="g-metric-val">{stats.output}</span>
              </div>
              <div class="g-metric">
                <span class="g-metric-label">Daily upkeep</span>
                <span class="g-metric-val">{stats.upkeep} coin</span>
              </div>
            </div>
          </>
        ) : (
          <div class="g-full-economy">
            {SUPPLY_CHAINS.map((c) => (
              <div class="g-mini-chain" key={c.id}>
                {c.extractorId ? (
                  <img class="b" src={`./guide/models/${c.extractorId}.webp`} alt={c.extractorName} loading="lazy" />
                ) : (
                  <img class="r" src="./guide/models/res-furniture.webp" alt="Furniture input" loading="lazy" />
                )}
                <img class="r" src={`./guide/models/res-${c.rawGood}.webp`} alt={c.rawLabel} loading="lazy" />
                <span class="g-mini-chain-lbl">-&gt;</span>
                <img class="b" src={`./guide/models/${c.processorId}.webp`} alt={c.processorName} loading="lazy" />
                <span class="g-mini-chain-lbl">-&gt;</span>
                <img class="r" src={`./guide/models/res-${c.outputGood}.webp`} alt={c.outputLabel} loading="lazy" />
                <span class="g-mini-chain-lbl">{c.outputLabel}</span>
              </div>
            ))}
          </div>
        )}
      </Beat>

      <Beat
        id="homes"
        num="02B / HOUSING & WORKFORCE"
        headline={GUIDE_COPY.economy.homesHeadline}
        consequence={house.sentence}
        disclosureLabel="What does upgrading a house cost?"
        disclosureOpen={openDisclosure === "house-cost"}
        onToggleDisclosure={() => toggleDisclosure("house-cost")}
        disclosureContent={
          <div>
            <p style={{ margin: "0 0 6px" }}>
              <strong style={{ color: "var(--g-ink)" }}>House Level {house.level} build/upgrade cost:</strong>{" "}
              <span class="g-mono">{house.cost}</span>
            </p>
            <p style={{ margin: 0 }}>
              Houses feed highest built level first, falling back to the highest tier they can afford. Fed level sets next day's workers and tax.
            </p>
          </div>
        }
        footnote={GUIDE_COPY.economy.homesFootnote}
        bridge={GUIDE_COPY.economy.homesBridge}
        controls={
          <StopSlider
            label="House level"
            stops={HOUSE_TIERS.map((h) => ({ value: h.level, label: `Level ${h.level}` }))}
            index={houseIdx}
            onChange={setHouseIdx}
            valueText={`House Level ${house.level}: ${house.workers} workers, ${house.tax} tax`}
          />
        }
      >
        <div class="g-house-stage">
          <div class="g-house-needs" aria-label="Daily consumption">
            <span class="g-metric-label">Daily needs</span>
            {house.needs.map((n) => (
              <div class="g-need-item" key={`${house.level}-${n.good}`}>
                <span>{n.label}</span>
                <img src={`./guide/models/res-${n.good}.webp`} alt={n.label} loading="lazy" />
              </div>
            ))}
          </div>

          <div class="g-house-center" key={house.model}>
            {house.requiresChurch && (
              <img
                class="g-house-church"
                src="./guide/models/church.webp"
                alt="Church required for Level 4 houses"
                loading="lazy"
              />
            )}
            <Cutout model={house.model} alt={`Level ${house.level} Roman house`} width={236} />
          </div>

          <div class="g-house-yield" aria-label="Workers and daily tax">
            <span class="g-metric-label">Provides next day</span>
            <div class="g-worker-ticks" aria-hidden="true">
              {Array.from({ length: house.workers }).map((_, i) => (
                <span class="g-worker-tick" key={i} style={{ animationDelay: `${i * 22}ms` }} />
              ))}
            </div>
            <div class="g-mono" style={{ fontSize: "20px", fontWeight: 500 }}>
              {house.workers} workers · +{house.tax} coin tax
            </div>
          </div>
        </div>
      </Beat>
    </>
  );
}
