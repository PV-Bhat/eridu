import { useState } from "preact/hooks";
import { GOOD_ORDER, GOOD_LABELS, GoodIcon, type GoodId } from "../assets/icons";
import type { AgentDistrictData } from "../types";
import { quantity, compactNumber } from "./card-model";

export function InventoryTray({ agent }: { agent: AgentDistrictData }) {
  const [detail, setDetail] = useState<GoodId | null>(null);
  return <div class="inventory-tray" role="group" aria-label="Inventory">
    {GOOD_ORDER.map(good => {
      const kept = quantity(agent, good);
      const listed = agent.listedGoods?.[good];
      const short = agent.shortageGoods?.includes(good);
      const text = GOOD_LABELS[good] + " · " + kept.toLocaleString("en-US") + " kept" +
        (agent.listedGoods ? " · " + (listed ?? 0).toLocaleString("en-US") + " listed" : "") +
        (short ? " · Shortage" : "");
      return <button type="button" key={good} aria-label={text} aria-expanded={detail === good}
        onPointerEnter={e => { if (e.pointerType === "mouse") setDetail(good); }}
        onPointerLeave={e => { if (e.pointerType === "mouse") setDetail(null); }}
        onFocus={() => setDetail(good)} onClick={() => setDetail(good)} onBlur={() => setDetail(null)}>
        <GoodIcon good={good} size={24} className={kept === 0 ? "depleted" : ""}/>
        {compactNumber(kept)}
        {(listed ?? 0) > 0 && <i class="surplus" aria-hidden="true">↑</i>}
        {short && <i class="shortage" aria-hidden="true">↓</i>}
        {detail === good && <span role="tooltip">{text}</span>}
      </button>;
    })}
  </div>;
}
