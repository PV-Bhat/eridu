import { useState } from "preact/hooks";
import { GUIDE_COPY } from "../copy";
import { EFFORT_PRESETS, SIGNAL_KINDS, settlePlan, type Effort, type SignalKind } from "../facts";
import { Beat } from "../parts/Beat";
import { StopSlider } from "../parts/StopSlider";

const EFFORT_CYCLE: readonly Effort[] = ["sleep", "low", "medium", "high"];
const EFFORT_LABEL: Readonly<Record<Effort, string>> = {
  sleep: "Sleep",
  low: "Low",
  medium: "Med",
  high: "High",
};

export function PoliciesChapter({
  openDisclosure,
  toggleDisclosure,
}: {
  openDisclosure: string | null;
  toggleDisclosure: (id: string) => void;
}) {
  // 4A state
  const [bread, setBread] = useState(6);
  const [linked, setLinked] = useState(false);
  const [townHall, setTownHall] = useState(false);
  const [guildWorkers, setGuildWorkers] = useState(0);
  const [sigKind, setSigKind] = useState<SignalKind>("computed");

  // 4B state
  const [presetId, setPresetId] = useState<"steady" | "burst" | "automate" | "custom">("burst");
  const [plan, setPlan] = useState<Effort[]>([...EFFORT_PRESETS[1]!.plan]);

  const orderReady = bread >= 10;
  const sharedSlots = 3 + (townHall ? 1 : 0);
  const policySlots = 2 + guildWorkers;

  const activeSignal = SIGNAL_KINDS.find((s) => s.id === sigKind)!;
  const settled = settlePlan(plan, 2);
  const finalBank = settled[settled.length - 1]?.bankAfter ?? 0;
  const hadDowngrade = settled.some((d) => d.downgraded);
  const hadCheckin = settled.some((d) => d.freeCheckin);

  const policyConsequence = linked
    ? "Same-day coordination: Agent-2's rule reads Agent-1's public signal and sends stock before the day closes, even if both agents are asleep."
    : orderReady
      ? "Bread reached 10. The saved rule delivers the basket to the castle order for +90 coin (+30 net score) with zero manual actions."
      : `Bread is ${bread} (needs 10). The rule waits cleanly until stock reaches the threshold.`;

  const effortConsequence =
    presetId !== "custom"
      ? EFFORT_PRESETS.find((p) => p.id === presetId)!.summary
      : hadCheckin
        ? "After 10 sleeping days, a free low-effort check-in wakes the governor while keeping buildings and rules running."
        : hadDowngrade
          ? "Credits ran short on a High day, so the engine automatically stepped down to the highest affordable tier instead of sleeping."
          : `Custom 10-day schedule settled cleanly with ${finalBank} compute credits banked. Production never paused.`;

  const cycleDay = (index: number) => {
    setPresetId("custom");
    setPlan((prev) => {
      const next = [...prev];
      const cur = EFFORT_CYCLE.indexOf(next[index] ?? "medium");
      next[index] = EFFORT_CYCLE[(cur + 1) % EFFORT_CYCLE.length]!;
      return next;
    });
  };

  return (
    <>
      <Beat
        id="policies"
        num="04A / POLICIES & SIGNALS"
        headline={GUIDE_COPY.policies.headline}
        lead={GUIDE_COPY.policies.lead}
        consequence={policyConsequence}
        disclosureLabel="Four kinds of signal"
        disclosureOpen={openDisclosure === "signals"}
        onToggleDisclosure={() => toggleDisclosure("signals")}
        disclosureContent={
          <div>
            <div class="g-seg" role="group" aria-label="Signal kinds" style={{ marginBottom: "12px" }}>
              {SIGNAL_KINDS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  class="g-seg-btn"
                  aria-pressed={sigKind === s.id}
                  onClick={() => setSigKind(s.id)}
                >
                  {s.label}
                </button>
              ))}
            </div>
            <p style={{ margin: "0 0 10px", color: "var(--g-ink)" }}>{activeSignal.description}</p>
            <svg viewBox="0 0 400 72" width="100%" height="72" aria-label={`${activeSignal.label} 20-day trace`}>
              <line x1="8" y1="60" x2="392" y2="60" stroke="var(--g-hairline-strong)" stroke-width="1" />
              <polyline
                fill="none"
                stroke="var(--g-accent)"
                stroke-width="2.5"
                stroke-linejoin="round"
                points={activeSignal.values
                  .map((v, i) => {
                    const max = sigKind === "counter" ? 10 : 1;
                    const x = 12 + i * 19.8;
                    const y = 56 - (v / max) * 44;
                    return `${x.toFixed(1)},${y.toFixed(1)}`;
                  })
                  .join(" ")}
              />
            </svg>
          </div>
        }
        footnote={GUIDE_COPY.policies.footnote}
        bridge={GUIDE_COPY.policies.bridge}
        controls={
          <>
            {!linked && (
              <StopSlider
                label="Bread in stock"
                stops={[0, 4, 6, 8, 10, 12, 14].map((v) => ({ value: v, label: `${v} bread` }))}
                index={[0, 4, 6, 8, 10, 12, 14].indexOf(bread)}
                onChange={(idx) => setBread([0, 4, 6, 8, 10, 12, 14][idx] ?? 6)}
                valueText={`${bread} bread in stock (${orderReady ? "rule fires" : "rule waits"})`}
              />
            )}
            <button
              type="button"
              class="g-action-btn is-ghost"
              aria-pressed={linked}
              onClick={() => setLinked((v) => !v)}
            >
              {linked ? "Back to single-agent order rule" : "Connect a second agent"}
            </button>
          </>
        }
      >
        <div class="g-policy-grid">
          <div>
            {!linked ? (
              <div class="g-rule-box">
                <div class="g-rule-row">
                  <span class="g-rule-kw">SIGNAL</span>
                  <span>
                    order_ready = bread ({bread}) &gt;= 10 and cloth (6) &gt;= 6 and furniture (4) &gt;= 4
                  </span>
                </div>
                <div class="g-rule-row" data-fired={orderReady ? "true" : undefined}>
                  <span class="g-rule-kw">WHEN</span>
                  <span>order_ready is {orderReady ? "TRUE" : "FALSE"}</span>
                </div>
                <div class="g-rule-row" data-fired={orderReady ? "true" : undefined} data-dim={!orderReady ? "true" : undefined}>
                  <span class="g-rule-kw">DO</span>
                  <span>deliver to castle order</span>
                  {orderReady && <span class="g-rule-outcome">+90 coin</span>}
                </div>
                <div class="g-rule-row" data-fired={!orderReady ? "true" : undefined} data-dim={orderReady ? "true" : undefined}>
                  <span class="g-rule-kw">ELSE</span>
                  <span>wait</span>
                </div>
              </div>
            ) : (
              <div class="g-rule-box">
                <div class="g-rule-row" data-fired="true">
                  <span class="g-rule-kw">AGENT-1</span>
                  <span>signal cloth_short = cloth &lt; 6 (TRUE)</span>
                </div>
                <div class="g-rule-row" data-fired="true">
                  <span class="g-rule-kw">AGENT-2</span>
                  <span>when Agent-1/cloth_short -&gt; give 6 cloth to Agent-1</span>
                </div>
                <div class="g-rule-row">
                  <span class="g-rule-kw">RESULT</span>
                  <span>Cross-seat signal settles on the same day, even while asleep</span>
                </div>
              </div>
            )}

            <div style={{ marginTop: "18px" }}>
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "10px" }}>
                <span class="g-metric-label">
                  Daily action budget: {sharedSlots} shared + {policySlots} policy-only
                </span>
                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    class="g-seg-btn"
                    style={{ border: "1px solid var(--g-hairline)" }}
                    aria-pressed={townHall}
                    onClick={() => setTownHall((v) => !v)}
                  >
                    {townHall ? "Town Hall (+1)" : "+ Town Hall"}
                  </button>
                  <button
                    type="button"
                    class="g-seg-btn"
                    style={{ border: "1px solid var(--g-hairline)" }}
                    aria-pressed={guildWorkers > 0}
                    onClick={() => setGuildWorkers((w) => (w >= 4 ? 0 : w + 2))}
                  >
                    Guild Hall workers: {guildWorkers}
                  </button>
                </div>
              </div>
              <div class="g-action-notches" aria-label={`${sharedSlots} shared actions and ${policySlots} policy-only actions`}>
                {Array.from({ length: sharedSlots }).map((_, i) => (
                  <span class="g-notch is-shared" key={`s-${i}`} title="Shared action (manual or policy)" />
                ))}
                {Array.from({ length: policySlots }).map((_, i) => (
                  <span class="g-notch is-policy" key={`p-${i}`} title="Policy-only action" />
                ))}
              </div>
            </div>
          </div>

          <div class="g-gov-aside">
            <img
              class="gov"
              src="./guide/models/governor-writing.webp"
              alt="Roman governor writing policy rules on a wax tablet"
              loading="lazy"
            />
          </div>
        </div>
      </Beat>

      <Beat
        id="effort"
        num="04B / EFFORT & SLEEP"
        headline={GUIDE_COPY.policies.effortHeadline}
        lead={GUIDE_COPY.policies.effortLead}
        consequence={effortConsequence}
        footnote={GUIDE_COPY.policies.effortFootnote}
        bridge={GUIDE_COPY.policies.effortBridge}
        controls={
          <div class="g-seg" role="group" aria-label="10-day thinking presets">
            {EFFORT_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                class="g-seg-btn"
                aria-pressed={presetId === p.id}
                onClick={() => {
                  setPresetId(p.id);
                  setPlan([...p.plan]);
                }}
              >
                {p.label}
              </button>
            ))}
          </div>
        }
      >
        <div class="g-days-grid" role="group" aria-label="10-day effort schedule (click any day to cycle)">
          {settled.map((d, idx) => (
            <button
              key={d.day}
              type="button"
              class="g-day-col"
              onClick={() => cycleDay(idx)}
              title={`Day ${d.day}: ${EFFORT_LABEL[d.actual]} (${d.cost} credits, bank ${d.bankAfter})`}
            >
              <div class="g-day-bar-track">
                <span class="g-day-bar" data-effort={d.actual} />
              </div>
              <span class="g-day-lbl">D{d.day}</span>
              <span class="g-day-tier">
                {d.freeCheckin ? "Free" : EFFORT_LABEL[d.actual]}
              </span>
            </button>
          ))}
        </div>

        <div class="g-day-work-row">
          <img src="./guide/models/farm.webp" alt="Farm working" loading="lazy" />
          <img src="./guide/models/bakery.webp" alt="Bakery working" loading="lazy" />
          <span>Buildings & saved policies run all 10/10 days · Credits banked: {finalBank}</span>
        </div>
      </Beat>
    </>
  );
}
