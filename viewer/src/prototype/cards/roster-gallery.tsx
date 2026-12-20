import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { ResearchDayFrame } from "../types";
import { cardsFor, deckSubtitleFor, majorityArchetypeFor, stateNames, type Card } from "./card-model";
import { PlayerCard } from "./player-card";
import { FolioFrame, plural, type FolioPage } from "../ui/kit";

const sorts = {
  Rank: (c: Card) => c.rank,
  Wealth: (c: Card) => -c.agent.wealth,
  Workforce: (c: Card) => -c.agent.workers,
  Automation: (c: Card) => -c.automation.pct,
  "Fired today": (c: Card) => -c.agent.firingsToday,
};

export function RosterGallery({ frame, act2, onClose, onSelectSeat, onChangeFolioPage }: {
  frame: ResearchDayFrame; act2: boolean; onClose: () => void; onSelectSeat: (seat: string) => void; onChangeFolioPage?: (page: FolioPage) => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    (headingRef.current ?? panel.current)?.focus();
  }, []);
  const [sort, setSort] = useState<keyof typeof sorts>("Rank");
  const [role, setRole] = useState("");
  const [state, setState] = useState("");
  const cards = useMemo(() => cardsFor(frame,act2), [frame,act2]);
  const majorityArchetype = useMemo(() => majorityArchetypeFor(cards), [cards]);
  const roles = [...new Set(cards.map(c => c.archetype))].sort();
  const shown = cards.filter(c => (!role || role === c.archetype) && (!state || state === c.state))
    .sort((a,b) => sorts[sort](a)-sorts[sort](b) || a.rank-b.rank);
  const content = <div ref={panel} tabIndex={-1} class="roster-gallery is-in-folio">
    {!onChangeFolioPage && (
      <header>
        <h1 ref={headingRef} tabIndex={-1}>
          Citizens{" "}
          <small aria-live="polite">
            <span class="num">{shown.length}</span> of <span class="num">{cards.length}</span>
            {act2 && <> · Day <span class="num">100</span> record</>}
          </small>
        </h1>
        <button type="button" onClick={onClose}>Close</button>
      </header>
    )}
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
      <span class="roster-shown-count" aria-live="polite">
        <span class="num">{shown.length}</span> of <span class="num">{plural(cards.length, "agent")}</span>
        {act2 && <> · Day <span class="num">100</span> record</>}
      </span>
    </div>
    {!shown.length && <p>No agents match these filters.</p>}
    <div class="roster-grid">
      {shown.map(card => <button key={card.agent.seat} type="button" class="roster-choice"
        aria-label={`Focus ${card.identity.nickname}, ${card.agent.displayName}, rank ${card.rank}`}
        onClick={() => onSelectSeat(card.agent.seat)}>
        <PlayerCard card={card} subtitle={deckSubtitleFor(card, majorityArchetype)}/>
      </button>)}
    </div>
  </div>;
  if (!onChangeFolioPage) return content;
  return <FolioFrame activePage="citizens" onChangePage={onChangeFolioPage} onClose={onClose} counts={{ citizens: cards.length }}>
    {content}
  </FolioFrame>;
}
