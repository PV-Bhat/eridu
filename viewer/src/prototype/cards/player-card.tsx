import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { AgentDistrictData, ResearchDayFrame } from "../types";
import { GOOD_ORDER, GOOD_LABELS, GoodIcon, StateGlyph } from "../assets/icons";
import { getHouseEmblem, renderHouseEmblemSvg } from "../stage/house-emblems";
import { cardsFor, compactNumber, crossesHouses, policyLabel, policyWindow, quantity, stateNames, type Card } from "./card-model";
import { lazy, Suspense } from "preact/compat";
import { InventoryTray } from "./inventory-tray";
import "./cards.css";

// Defer the grid and road mesh until the viewer actually needs a portrait.
const DistrictPlan = lazy(() => import("./district-plan").then(module => ({ default: module.DistrictPlan })));

interface Actions {
  following: boolean;
  onFollow: () => void;
  onStep: (seat: string) => void;
  onTab: (tab: "policies" | "messages") => void;
  onFolio: () => void;
}

function Crest({ card }: { card: Card }) {
  const { agent, identity, archetype, state, rank, frame } = card;
  const emblem = useMemo(() => renderHouseEmblemSvg(getHouseEmblem(agent.seat,agent.index),36,
    { monochrome: true, cutoutFill: "var(--surface)" }), [agent.seat, agent.index]);
  return <div class="player-crest">
    <span class="player-emblem" dangerouslySetInnerHTML={{ __html: emblem }}/>
    <div title={agent.displayName}><strong>{identity.nickname}</strong><span title={archetype}>{archetype}</span></div>
    <div class="player-rank">{rank} of {frame.agents.length}
      <span class={"player-state " + state}><StateGlyph state={state} size={15}/>{stateNames[state]}</span>
    </div>
  </div>;
}

function Stats({ card, compact }: { card: Card; compact: boolean }) {
  const { agent, automation, wealthRatio, workforceRatio, share } = card;
  const rows: [string, string, number, string][] = [
    ["Wealth share", (share*100).toFixed(1)+"%", wealthRatio, "M2 12V6h3v6m2 0V2h3v10m2 0V4h2v8"],
    ["Workforce", compactNumber(agent.workers), workforceRatio, "M2 14v-2a6 5 0 0 1 12 0v2M5 4a3 3 0 1 1 6 0 3 3 0 1 1-6 0"],
    ["Automation", automation.pct+"%", automation.pct/100, "M2 7a6 6 0 0 1 11-2M13 1v4H9M14 9a6 6 0 0 1-11 2M3 15v-4h4"],
    ["Policy throughput", agent.firingsToday+" of "+agent.policyCount,
      agent.firingsToday/Math.max(1,agent.policyCount), "M2 3h12M2 8h8M2 13h5m4-2 2 2 2-4"],
  ];
  return <div class="player-stats">
    {rows.slice(0,compact ? 1 : 4).map(([name,value,ratio,path]) =>
      <div key={name} title={name === "Wealth share" ? agent.wealth.toLocaleString("en-US") + " wealth" : name + " · " + value}>
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><path d={path}/></svg>
        {name}<span><i style={{ width: Math.min(100,Math.max(0,100*ratio))+"%" }}/></span>
        <b key={card.frame.day}>{value}</b>
      </div>)}
  </div>;
}

function Signatures({ card }: { card: Card }) {
  const { agent, frame } = card;
  const [windowData, setWindowData] = useState<{ frame: ResearchDayFrame; count: Awaited<ReturnType<typeof policyWindow>> }>();
  useEffect(() => {
    if (!agent.policies.length || frame.eventsUnavailable) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      policyWindow(frame, controller.signal).then(count => {
        if (!controller.signal.aborted) setWindowData({ frame, count });
      }).catch(() => { /* Keep the explicitly day-scoped figures when history is unavailable. */ });
    }, 350);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [frame, !!agent.policies.length]);
  const count = windowData?.frame === frame ? windowData.count : undefined;
  const days = count ? Math.min(10,frame.day) : 1;
  const period = days > 1 ? "Last " + days + " days" : "Day " + frame.day;
  const top = agent.policies.map(policy => ({ policy, n: count?.(policy) ?? policy.firedToday }))
    .sort((a,b) => b.n-a.n || a.policy.orderIndex-b.policy.orderIndex).slice(0,3);
  return <div class="player-signatures" aria-label={"Signature policies · "+period}>
    {!top.length && <span>No policies</span>}
    {top.map(({ policy, n }) => <span key={policy.id} title={policyLabel(policy)+" · "+n+" firings · "+period}>
      <span>{policyLabel(policy)}</span>
      {crossesHouses(policy,frame) && <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" role="img" aria-label="Cross-agent">
        <path d="M6 5l2-2a3.5 3.5 0 1 1 5 5l-2 2M10 11l-2 2a3.5 3.5 0 0 1-5-5l2-2M5 11l6-6"/>
      </svg>}<b>{n}</b>
    </span>)}
  </div>;
}

export function PlayerCard({ card, actions }: { card: Card; actions?: Actions }) {
  const { agent, frame, identity } = card;
  return <div class={"player-card" + (actions ? "" : " compact")} style={{ "--house": identity.baseHex }}>
    <Crest card={card}/>
    <Suspense fallback={<div class="district-plan" aria-busy="true"/>}>
      <DistrictPlan frame={frame} agent={agent}/>
    </Suspense>
    <Stats card={card} compact={!actions}/>
    {actions ? <>
      <InventoryTray agent={agent}/>
      <Signatures card={card}/>
      <div class="player-actions">
        <button type="button" onClick={actions.onFollow} aria-pressed={actions.following}>{actions.following ? "Following" : "Follow in 3D"}</button>
        <button type="button" onClick={() => actions.onTab("policies")}>Policies</button>
        <button type="button" onClick={() => actions.onTab("messages")}>Messages</button>
        <button type="button" onClick={actions.onFolio}>Full folio</button>
      </div>
    </> : <div class="player-holdings">
      {[...GOOD_ORDER].sort((a,b) => quantity(agent,b)-quantity(agent,a)).slice(0,3).map(good =>
        <span key={good} title={GOOD_LABELS[good]+" · "+quantity(agent,good).toLocaleString("en-US")}>
          <GoodIcon good={good} size={21}/>{compactNumber(quantity(agent,good))}
        </span>)}
    </div>}
  </div>;
}

export function FocusedPlayerCard({ frame, agent, act2, ...actions }: Actions & {
  frame: ResearchDayFrame; agent: AgentDistrictData; act2: boolean;
}) {
  const cards = useMemo(() => cardsFor(frame,act2), [frame,act2]);
  const index = cards.findIndex(c => c.agent.seat === agent.seat);
  const step = useRef(actions.onStep);
  step.current = actions.onStep;
  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.metaKey || event.altKey || event.ctrlKey ||
          !["ArrowLeft","ArrowRight"].includes(event.key) ||
          document.querySelector('[role="dialog"],.eridu-board') ||
          (event.target instanceof Element && event.target.closest('input,textarea,select,[contenteditable=true],[role=slider],[role=separator]'))) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const neighbor = cards[index + (event.key === "ArrowRight" ? 1 : -1)];
      if (neighbor) step.current(neighbor.agent.seat);
    }
    window.addEventListener("keydown", keydown, true);
    return () => window.removeEventListener("keydown", keydown, true);
  }, [cards,index]);
  const card = cards[index];
  return card ? <PlayerCard key={agent.seat} actions={actions} card={card}/> : null;
}
