import { useEffect, useRef, useState } from "preact/hooks";
import { GUIDE_COPY } from "../copy";
import { HEADCOUNT_STOPS, headcountStats } from "../facts";
import { Beat } from "../parts/Beat";
import { Cutout } from "../parts/Cutout";
import { StopSlider } from "../parts/StopSlider";

function ringPosition(index: number, total: number, scale = 1) {
  if (total === 1) return { x: 0, y: Math.round(122 * scale) };
  const isTwoRing = total === 20;
  const ringIdx = isTwoRing && index >= 8 ? 1 : 0;
  const countInRing = isTwoRing ? (ringIdx === 0 ? 8 : 12) : total;
  const localIdx = isTwoRing && ringIdx === 1 ? index - 8 : index;
  const radius = (isTwoRing ? (ringIdx === 0 ? 124 : 178) : total <= 5 ? 136 : 162) * scale;
  const angle = (localIdx / countInRing) * Math.PI * 2 - Math.PI / 2;
  return {
    x: Math.round(Math.cos(angle) * radius),
    y: Math.round(Math.sin(angle) * radius * 0.9),
  };
}

export function HeadcountChapter({
  openDisclosure,
  toggleDisclosure,
}: {
  openDisclosure: string | null;
  toggleDisclosure: (id: string) => void;
}) {
  const [stopIdx, setStopIdx] = useState(3); // default N = 5
  const stageRef = useRef<HTMLDivElement>(null);
  const [ringScale, setRingScale] = useState(1);
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => setRingScale(Math.min(1, Math.max(0.55, el.clientWidth / 440)));
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const n = HEADCOUNT_STOPS[stopIdx] ?? 5;
  const st = headcountStats(n);

  const consequence =
    n === 1
      ? "One solo governor owns every building, pays the smallest castle bill (88), and holds all 130,000 policy evaluation nodes."
      : n <= 3
        ? `${n} agents scale the castle bill to ${st.castleBill.toLocaleString()}, while still sharing just 1 open castle order at a time.`
        : `${n} agents share ${st.openOrders} concurrent castle orders and ${st.traderQuota} trader quota per good, while each seat's daily policy budget narrows to ${st.nodeBudget.toLocaleString()} nodes.`;

  return (
    <Beat
      id="headcount"
      num="05 / AGENT NUMBERS (N = 1 TO 20)"
      headline={GUIDE_COPY.headcount.headline}
      lead={GUIDE_COPY.headcount.lead}
      consequence={consequence}
      disclosureLabel="What else scales with headcount?"
      disclosureOpen={openDisclosure === "headcount-more"}
      onToggleDisclosure={() => toggleDisclosure("headcount-more")}
      disclosureContent={
        <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "16px", alignItems: "center" }}>
          <div>
            <p class="g-mono" style={{ margin: "0 0 6px", color: "var(--g-ink)" }}>
              Open castle orders: {st.openOrders} · Trader quota: {st.traderQuota}/good · Starting wealth: {st.startWealth.toLocaleString()}
            </p>
            <p class="g-mono" style={{ margin: "0 0 8px", color: "var(--g-ink)" }}>
              Monument contributors needed: {st.minContributors} (Temple wine: {st.minWineContributors})
            </p>
            <p style={{ margin: 0 }}>{GUIDE_COPY.headcount.traderNote}</p>
          </div>
          <img src="./guide/models/barge.webp" alt="Merchant barge" width="110" loading="lazy" />
        </div>
      }
      footnote={GUIDE_COPY.headcount.footnote}
      bridge={GUIDE_COPY.headcount.bridge}
      controls={
        <StopSlider
          label="Number of AI agents"
          stops={HEADCOUNT_STOPS.map((v) => ({ value: v, label: v === 1 ? "1 agent" : `${v} agents` }))}
          index={stopIdx}
          onChange={setStopIdx}
          valueText={`${n} agents, castle bill ${st.castleBill}, policy budget ${st.nodeBudget} nodes per agent`}
        />
      }
    >
      <div ref={stageRef} class="g-ring-stage" aria-label={`${n} AI agent emblems around the Sovereign Citadel`}>
        <div class="g-ring-castle">
          <Cutout model={n >= 10 ? "castle-3" : n >= 3 ? "castle-2" : "castle-1"} alt="Central Castle" width={142} />
        </div>
        {Array.from({ length: n }).map((_, i) => {
          const pos = ringPosition(i, n, ringScale);
          const num = String(i + 1).padStart(2, "0");
          return (
            <span
              key={num}
              class="g-ring-seat"
              style={{
                transform: `translate(${pos.x}px, ${pos.y}px)`,
              }}
            >
              <img src={`./icons/agents/agent-${num}.webp`} alt={`Agent-${i + 1}`} loading="lazy" />
            </span>
          );
        })}
      </div>

      <div class="g-metric-row">
        <div class="g-metric">
          <span class="g-metric-label">Castle bill / level</span>
          <span class="g-metric-val">{st.castleBill.toLocaleString()}</span>
        </div>
        <div class="g-metric">
          <span class="g-metric-label">Policy nodes / agent</span>
          <span class="g-metric-val">{st.nodeBudget.toLocaleString()}</span>
        </div>
        <div class="g-metric">
          <span class="g-metric-label">Open orders</span>
          <span class="g-metric-val">{st.openOrders}</span>
        </div>
      </div>
    </Beat>
  );
}
