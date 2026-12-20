import { useMemo, useState } from "preact/hooks";
import { GOOD_ORDER, GOOD_LABELS, GoodIcon, type GoodId } from "../assets/icons";
import type { AgentDistrictData } from "../types";
import { quantity, compactNumber } from "./card-model";

export function InventoryTray({ agent }: { agent: AgentDistrictData }) {
  const [detail, setDetail] = useState<GoodId | null>(null);
  const [showAll, setShowAll] = useState(false);

  const ranked = useMemo(
    () =>
      GOOD_ORDER.map((good) => ({
        good,
        kept: quantity(agent, good),
        listed: agent.listedGoods?.[good],
        short: Boolean(agent.shortageGoods?.includes(good)),
      })).sort((a, b) => b.kept - a.kept || Number(b.short) - Number(a.short)),
    [agent],
  );

  const visible = showAll ? ranked : ranked.slice(0, 3);

  return (
    <div class="inventory-tray-wrap">
      <div class="inventory-tray is-labeled" role="group" aria-label="Inventory">
        {visible.map(({ good, kept, listed, short }) => {
          const text =
            GOOD_LABELS[good] +
            " · " +
            kept.toLocaleString("en-US") +
            " kept" +
            (agent.listedGoods ? " · " + (listed ?? 0).toLocaleString("en-US") + " listed" : "") +
            (short ? " · Shortage" : "");
          return (
            <button
              type="button"
              key={good}
              class="inv-row-btn"
              aria-label={text}
              aria-expanded={detail === good}
              onPointerEnter={(e) => { if (e.pointerType === "mouse") setDetail(good); }}
              onPointerLeave={(e) => { if (e.pointerType === "mouse") setDetail(null); }}
              onFocus={() => setDetail(good)}
              onClick={() => setDetail(good)}
              onBlur={() => setDetail(null)}
            >
              <GoodIcon good={good} size={28} className={kept === 0 ? "depleted" : ""} />
              <span class="inv-name">{GOOD_LABELS[good]}</span>
              <span class="inv-qty num">{compactNumber(kept)}</span>
              {short && <span class="inv-tag is-short">Short</span>}
              {!short && (listed ?? 0) > 0 && <span class="inv-tag is-surplus">Listed</span>}
            </button>
          );
        })}
      </div>
      {ranked.length > 3 && (
        <button
          type="button"
          class="inv-toggle-all"
          aria-expanded={showAll}
          onClick={() => setShowAll((v) => !v)}
        >
          {showAll ? "Show top 3 goods" : `Show all ${ranked.length} goods`}
        </button>
      )}
    </div>
  );
}
