import { useMemo, useRef, useState } from "preact/hooks";
import type { ResearchDayFrame } from "../types";
import { useFunnelFocusTrap } from "../run-funnel";
import { cardsFor, stateNames, type Card } from "./card-model";
import { PlayerCard } from "./player-card";

const sorts = {
  Rank: (c: Card) => c.rank,
  Wealth: (c: Card) => -c.agent.wealth,
  Workforce: (c: Card) => -c.agent.workers,
  Automation: (c: Card) => -c.automation.pct,
  "Fired today": (c: Card) => -c.agent.firingsToday,
};

export function RosterGallery({ frame, act2, onClose, onSelectSeat }: {
  frame: ResearchDayFrame; act2: boolean; onClose: () => void; onSelectSeat: (seat: string) => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useFunnelFocusTrap(panel, true, onClose);
  const [sort, setSort] = useState<keyof typeof sorts>("Rank");
  const [role, setRole] = useState("");
  const [state, setState] = useState("");
  const cards = useMemo(() => cardsFor(frame,act2), [frame,act2]);
  const roles = [...new Set(cards.map(c => c.archetype))].sort();
  const shown = cards.filter(c => (!role || role === c.archetype) && (!state || state === c.state))
    .sort((a,b) => sorts[sort](a)-sorts[sort](b) || a.rank-b.rank);
  return <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Citizens" class="roster-gallery">
    <header>
      <h1>Citizens <small aria-live="polite">{shown.length} of {cards.length}{act2 && " · Day 100 record"}</small></h1>
      <button type="button" onClick={onClose}>Close</button>
    </header>
    <div class="roster-filter">
      <label>Sort by<select value={sort} onChange={e => setSort(e.currentTarget.value as keyof typeof sorts)}>
        {Object.keys(sorts).map(key => <option key={key}>{key}</option>)}
      </select></label>
      <label>Archetype<select value={role} onChange={e => setRole(e.currentTarget.value)}>
        <option value="">All</option>{roles.map(name => <option key={name}>{name}</option>)}
      </select></label>
      <label>State<select value={state} onChange={e => setState(e.currentTarget.value)}>
        <option value="">All</option>
        {Object.entries(stateNames).map(([id,label]) => <option key={id} value={id}>{label}</option>)}
      </select></label>
    </div>
    {!shown.length && <p>No citizens match these filters.</p>}
    <div class="roster-grid">
      {shown.map(card => <button key={card.agent.seat} type="button" class="roster-choice"
        aria-label={`Focus ${card.identity.nickname}, ${card.agent.displayName}, rank ${card.rank}`}
        onClick={() => onSelectSeat(card.agent.seat)}><PlayerCard card={card}/></button>)}
    </div>
  </div>;
}
