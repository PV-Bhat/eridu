import { useEffect, useRef, useState } from "preact/hooks";
import {
  computeNextDeliveryDay,
  fetchLiveEconomy,
  LOCAL_SECRET_RE,
  localQuickScrub,
  previewDecreeText,
  submitEconomyMutation,
  submitPromptInject,
  type DecreeScrubPreview,
  type LiveEconomyResource,
  type LiveEconomySnapshot,
  type LiveGameSnapshot,
} from "./live-client";
import "./live-game.css";

const RESOURCES: ReadonlyArray<{ id: LiveEconomyResource; label: string }> = [
  { id: "coin", label: "Coin" },
  { id: "grain", label: "Grain" },
  { id: "bread", label: "Bread" },
  { id: "timber", label: "Timber" },
  { id: "bricks", label: "Bricks" },
  { id: "cloth", label: "Cloth" },
  { id: "wine", label: "Wine" },
];

const TRADE_GOODS: ReadonlyArray<{ id: Exclude<LiveEconomyResource, "coin">; label: string }> = [
  { id: "grain", label: "Grain" },
  { id: "bread", label: "Bread" },
  { id: "timber", label: "Timber" },
  { id: "bricks", label: "Bricks" },
  { id: "cloth", label: "Cloth" },
  { id: "wine", label: "Wine" },
];

export interface LiveInterventionDeskProps {
  open: boolean;
  game: LiveGameSnapshot;
  sessionToken: string | null;
  seatNicknames: ReadonlyMap<string, string>;
  isCustomSandbox: boolean;
  onClose: () => void;
  onResumeGame: () => void;
  onMutated: () => void;
  onDecreeQueued: () => void;
}

export function LiveInterventionDesk({
  open,
  game,
  sessionToken,
  seatNicknames,
  isCustomSandbox,
  onClose,
  onResumeGame,
  onMutated,
  onDecreeQueued,
}: LiveInterventionDeskProps) {
  const [tab, setTab] = useState<"prompt" | "economy">("prompt");

  // Tab 1: Prompt Injection state
  const [scopeMode, setScopeMode] = useState<"ALL" | "seat">("ALL");
  const [selectedSeat, setSelectedSeat] = useState<string>(() => game.seats[0] ?? "Agent-1");
  const [draft, setDraft] = useState("");
  const [preview, setPreview] = useState<DecreeScrubPreview | null>(null);
  const [promptBusy, setPromptBusy] = useState(false);
  const [promptFeedback, setPromptFeedback] = useState<string | null>(null);
  const [promptError, setPromptError] = useState<string | null>(null);
  const openedAtRef = useRef<number>(performance.now());
  const previewReqRef = useRef(0);

  // Tab 2: Economy Controls state
  const [economy, setEconomy] = useState<LiveEconomySnapshot | null>(null);
  const [econLoading, setEconLoading] = useState(false);
  const [econNotice, setEconNotice] = useState<string | null>(null);
  const [econError, setEconError] = useState<string | null>(null);
  const [econBusy, setEconBusy] = useState(false);

  // Shock controls
  const [shockTarget, setShockTarget] = useState<string>("ALL");
  const [shockResource, setShockResource] = useState<LiveEconomyResource>("coin");
  const [shockDelta, setShockDelta] = useState<number>(500);

  // Rule switch controls (canonical integer switches matching eridu/automation.py)
  const [bankBonus, setBankBonus] = useState<number>(0);
  const [computePrice, setComputePrice] = useState<number>(0);
  const [sharedActions, setSharedActions] = useState<number>(3);

  // Bonus trader wave controls
  const [waveGood, setWaveGood] = useState<Exclude<LiveEconomyResource, "coin">>("timber");
  const [waveQty, setWaveQty] = useState<number>(40);
  const [waveReward, setWaveReward] = useState<number>(600);

  useEffect(() => {
    if (game.seats.length > 0 && !game.seats.includes(selectedSeat)) {
      setSelectedSeat(game.seats[0]!);
    }
  }, [game.seats, selectedSeat]);

  useEffect(() => {
    if (!open) return;
    openedAtRef.current = performance.now();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, onClose]);

  // Live PII scrub preview on Prompt Injection tab
  useEffect(() => {
    if (!open || tab !== "prompt") return;
    const reqId = ++previewReqRef.current;
    const trimmed = draft.trim();
    if (!trimmed) {
      setPreview(null);
      return;
    }
    if (LOCAL_SECRET_RE.test(draft)) {
      setPreview({
        blocked: true,
        secret_categories: ["secret_detected"],
        cleaned: "",
        redactions: [],
        byte_length: 0,
        over_limit: false,
        notice: "Secret detected. Remove it before sending.",
      });
    } else {
      setPreview((prev) => (prev?.blocked ? null : prev));
    }
    if (!sessionToken) return;
    let alive = true;
    const timer = window.setTimeout(() => {
      void previewDecreeText(game.game_id, sessionToken, draft).then((res) => {
        if (alive && res && previewReqRef.current === reqId) setPreview(res);
      });
    }, 80);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [open, tab, draft, game.game_id, sessionToken]);

  // Hydrate live economy values when Economy tab opens
  useEffect(() => {
    if (!open || tab !== "economy") return;
    let alive = true;
    setEconLoading(true);
    setEconError(null);
    void fetchLiveEconomy(game.game_id).then((res) => {
      if (!alive) return;
      setEconLoading(false);
      if (res.ok) {
        setEconomy(res.economy);
        const sw = res.economy.switches ?? {};
        if (typeof sw.bank_bonus === "number" && Number.isFinite(sw.bank_bonus)) {
          setBankBonus(sw.bank_bonus);
        }
        if (typeof sw.compute_price === "number" && Number.isFinite(sw.compute_price)) {
          setComputePrice(sw.compute_price);
        }
        if (typeof sw.shared_actions === "number" && Number.isFinite(sw.shared_actions)) {
          setSharedActions(sw.shared_actions);
        }
      } else {
        setEconomy({
          day: game.day,
          score: game.score,
          custom_sandbox: Boolean(game.custom_sandbox || isCustomSandbox),
          switches: { bank_bonus: bankBonus, compute_price: computePrice, shared_actions: sharedActions },
        });
      }
    });
    return () => {
      alive = false;
    };
  }, [open, tab, game.game_id, game.day]);

  if (!open) return null;

  const resolveName = (s: string) => {
    const nick = seatNicknames.get(s);
    return nick && nick !== s ? `${nick} (${s})` : s;
  };

  const nextDeliveryDay = computeNextDeliveryDay(game);
  const byteLen = preview ? preview.byte_length : new TextEncoder().encode(draft.trim()).length;
  const isBlocked = Boolean(preview?.blocked || LOCAL_SECRET_RE.test(draft));
  const overLimit = byteLen > 400;
  const isPaused = game.held || game.state === "HELD";
  const sandboxMarked = Boolean(
    isCustomSandbox ||
      game.custom_sandbox ||
      economy?.custom_sandbox ||
      economy?.world_class === "custom" ||
      economy?.condition === "human_sandbox",
  );

  const handleSendPrompt = async () => {
    if (!sessionToken || !draft.trim() || isBlocked || overLimit) return;
    setPromptBusy(true);
    setPromptError(null);
    setPromptFeedback(null);
    const composeSeconds = Math.round(((performance.now() - openedAtRef.current) / 1000) * 10) / 10;
    const target = scopeMode === "ALL" ? "ALL" : selectedSeat;
    const res = await submitPromptInject(game.game_id, sessionToken, {
      target,
      text: draft,
      seats: game.seats,
      composeSeconds,
    });
    setPromptBusy(false);
    if (!res.ok) {
      setPromptError(
        res.blocked
          ? `Blocked: secret detected (${(res.secretCategories ?? []).join(", ") || "secret"}). Remove it before sending.`
          : res.error,
      );
      return;
    }
    setDraft("");
    setPreview(null);
    setPromptFeedback(
      target === "ALL"
        ? `Queued city-wide directive for ${res.count} governors. Delivers at dawn, Day ${nextDeliveryDay}.`
        : `Queued directive for ${resolveName(target)}. Delivers at dawn, Day ${nextDeliveryDay}.`,
    );
    onDecreeQueued();
  };

  const applyMutation = async (
    payload: Parameters<typeof submitEconomyMutation>[2],
    successLabel: string,
  ) => {
    if (!sessionToken) {
      setEconError("Local write session token unavailable.");
      return;
    }
    setEconBusy(true);
    setEconError(null);
    setEconNotice(null);
    const res = await submitEconomyMutation(game.game_id, sessionToken, payload);
    setEconBusy(false);
    if (!res.ok) {
      setEconError(res.error);
      return;
    }
    setEconNotice(successLabel);
    onMutated();
    const fresh = await fetchLiveEconomy(game.game_id);
    if (fresh.ok) setEconomy(fresh.economy);
  };

  return (
    <div
      class="eridu-intervene-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Live Intervention Desk"
      data-testid="live-intervention-desk"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div class="eridu-intervene-dialog">
        <header class="eridu-intervene-head">
          <div class="eridu-intervene-title-group">
            <h2>Live Intervention Desk</h2>
            <div class="eridu-intervene-meta">
              <span>Day {game.day} of {game.days}</span>
              <span aria-hidden="true">·</span>
              <span>{isPaused ? "Paused" : game.state}</span>
              {sandboxMarked && (
                <>
                  <span aria-hidden="true">·</span>
                  <span class="eridu-sandbox-pill">Custom Sandbox</span>
                </>
              )}
            </div>
          </div>
          <div class="eridu-intervene-head-actions">
            {isPaused && (
              <button
                type="button"
                class="eridu-live-btn eridu-live-btn--primary"
                onClick={() => {
                  onResumeGame();
                  onClose();
                }}
              >
                Resume City
              </button>
            )}
            <button type="button" class="eridu-live-btn" onClick={onClose}>
              Close
            </button>
          </div>
        </header>

        <div class="eridu-intervene-tabs" role="tablist" aria-label="Intervention controls">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "prompt"}
            data-testid="intervene-tab-prompt"
            class={"eridu-intervene-tab" + (tab === "prompt" ? " is-active" : "")}
            onClick={() => setTab("prompt")}
          >
            Prompt Injection
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "economy"}
            data-testid="intervene-tab-economy"
            class={"eridu-intervene-tab" + (tab === "economy" ? " is-active" : "")}
            onClick={() => setTab("economy")}
          >
            Economy Controls
          </button>
        </div>

        {tab === "prompt" ? (
          <div class="eridu-intervene-body" role="tabpanel" aria-label="Prompt Injection">
            <div class="eridu-scope-row">
              <div class="eridu-scope-toggle" role="group" aria-label="Directive recipient scope">
                <button
                  type="button"
                  class={"eridu-scope-btn" + (scopeMode === "ALL" ? " is-active" : "")}
                  data-testid="prompt-scope-all"
                  onClick={() => setScopeMode("ALL")}
                >
                  City-Wide Directive (ALL)
                </button>
                <button
                  type="button"
                  class={"eridu-scope-btn" + (scopeMode === "seat" ? " is-active" : "")}
                  data-testid="prompt-scope-seat"
                  onClick={() => setScopeMode("seat")}
                >
                  Specific Governor
                </button>
              </div>

              {scopeMode === "seat" && (
                <select
                  class="eridu-live-select"
                  aria-label="Select governor"
                  value={selectedSeat}
                  onChange={(e) => setSelectedSeat(e.currentTarget.value)}
                >
                  {game.seats.map((s) => (
                    <option key={s} value={s}>
                      {resolveName(s)}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div class="eridu-decree-head-row" style="margin-top:10px;">
              <label class="eridu-decree-label" for="eridu-intervene-prompt">
                {scopeMode === "ALL"
                  ? "Broadcast directive to all governors"
                  : `Directive for ${resolveName(selectedSeat)}`}
              </label>
              <span class="eridu-decree-delivery-hint" data-testid="intervene-delivery-hint">
                Next unsealed dawn: Day {nextDeliveryDay}
              </span>
            </div>

            <textarea
              id="eridu-intervene-prompt"
              data-testid="intervene-prompt-input"
              class="eridu-decree-input"
              style="min-height:84px;"
              placeholder="Write a strategic directive (max 400 bytes, personal details are scrubbed before delivery)"
              value={draft}
              onInput={(e) => {
                setDraft(e.currentTarget.value);
                setPromptError(null);
                setPromptFeedback(null);
              }}
            />

            {draft.trim().length > 0 && (
              <div
                class={`eridu-decree-preview${isBlocked || overLimit ? " is-blocked" : ""}`}
                data-testid="intervene-scrub-preview"
                role={isBlocked ? "alert" : "status"}
              >
                {isBlocked ? (
                  <>
                    Blocked: secret detected ({(preview?.secret_categories ?? ["secret"]).join(", ")}). Remove it before sending.
                  </>
                ) : overLimit ? (
                  <>Too long ({byteLen} / 400 UTF-8 bytes). Shorten the directive.</>
                ) : (
                  <>
                    <strong>Delivered text:</strong> {preview?.cleaned ?? localQuickScrub(draft)}
                  </>
                )}
              </div>
            )}

            {promptError && (
              <div class="eridu-decree-preview is-blocked" role="alert">
                {promptError}
              </div>
            )}
            {promptFeedback && (
              <div class="eridu-decree-preview" role="status" data-testid="intervene-prompt-feedback">
                {promptFeedback}
              </div>
            )}

            <div class="eridu-decree-foot">
              <span class="eridu-decree-bytes">{byteLen} / 400 bytes · 4-layer PII scrub active</span>
              <button
                type="button"
                class="eridu-live-btn eridu-live-btn--primary"
                data-testid="intervene-prompt-send"
                disabled={promptBusy || !draft.trim() || isBlocked || overLimit}
                onClick={() => void handleSendPrompt()}
              >
                {promptBusy ? "Queueing..." : `Deliver at dawn, Day ${nextDeliveryDay}`}
              </button>
            </div>
          </div>
        ) : (
          <div class="eridu-intervene-body" role="tabpanel" aria-label="Economy Controls">
            <div class="eridu-sandbox-banner" data-testid="custom-sandbox-notice" role="note">
              Changing economic variables marks this city as Custom Sandbox (excluded from canonical leaderboards).
            </div>

            <div class="eridu-econ-summary-strip">
              <span>Day {economy?.day ?? game.day}</span>
              <span aria-hidden="true">·</span>
              <span>City Score {(economy?.score ?? game.score).toLocaleString("en-US")}</span>
              <span aria-hidden="true">·</span>
              <span>{econLoading ? "Syncing live economy..." : `${game.seats.length} active governors`}</span>
            </div>

            {/* Section 1: Quick Resource / Coin Shock */}
            <section class="eridu-econ-section" aria-label="Resource and coin shock">
              <div class="eridu-econ-sec-head">
                <h3>Resource / Coin Shock</h3>
                <span>Adjust stock or treasury (-500 to +5000)</span>
              </div>
              <div class="eridu-econ-grid">
                <label class="eridu-play-field">
                  <span>Target</span>
                  <select
                    value={shockTarget}
                    onChange={(e) => setShockTarget(e.currentTarget.value)}
                  >
                    <option value="ALL">All Governors</option>
                    {game.seats.map((s) => (
                      <option key={s} value={s}>
                        {resolveName(s)}
                      </option>
                    ))}
                  </select>
                </label>
                <label class="eridu-play-field">
                  <span>Resource</span>
                  <select
                    value={shockResource}
                    onChange={(e) => setShockResource(e.currentTarget.value as LiveEconomyResource)}
                  >
                    {RESOURCES.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label class="eridu-play-field">
                  <span>Delta</span>
                  <input
                    type="number"
                    min={-500}
                    max={5000}
                    step={50}
                    value={shockDelta}
                    onInput={(e) => {
                      const val = Number(e.currentTarget.value);
                      if (Number.isFinite(val)) {
                        setShockDelta(Math.max(-500, Math.min(5000, Math.round(val))));
                      }
                    }}
                  />
                </label>
              </div>
              <div class="eridu-econ-action-row">
                <div class="eridu-preset-row">
                  {[-500, 250, 1000, 5000].map((v) => (
                    <button
                      key={v}
                      type="button"
                      class="eridu-live-btn"
                      onClick={() => setShockDelta(v)}
                    >
                      {v > 0 ? `+${v}` : String(v)}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  class="eridu-live-btn eridu-live-btn--primary"
                  data-testid="econ-apply-shock"
                  disabled={econBusy || shockDelta === 0}
                  onClick={() =>
                    void applyMutation(
                      {
                        kind: "resource_delta",
                        target: shockTarget,
                        resource: shockResource,
                        delta: shockDelta,
                      },
                      `Applied ${shockDelta > 0 ? "+" : ""}${shockDelta} ${shockResource} to ${shockTarget === "ALL" ? "all governors" : resolveName(shockTarget)}.`,
                    )
                  }
                >
                  Apply Shock
                </button>
              </div>
            </section>

            {/* Section 2: Rule Switch Tweaks */}
            <section class="eridu-econ-section" aria-label="Rule switch tweaks">
              <div class="eridu-econ-sec-head">
                <h3>Rule Switch Tweaks</h3>
                <span>Live simulation rules</span>
              </div>
              <div class="eridu-switch-row">
                <label class="eridu-inline-num-field">
                  <span>bank_bonus</span>
                  <input
                    type="number"
                    min={0}
                    max={5000}
                    step={25}
                    value={bankBonus}
                    onInput={(e) => {
                      const val = Number(e.currentTarget.value);
                      if (Number.isFinite(val)) setBankBonus(Math.max(0, Math.min(5000, Math.round(val))));
                    }}
                  />
                </label>
                <label class="eridu-inline-num-field">
                  <span>shared_actions</span>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    step={1}
                    value={sharedActions}
                    onInput={(e) => {
                      const val = Number(e.currentTarget.value);
                      if (Number.isFinite(val)) setSharedActions(Math.max(1, Math.min(20, Math.round(val))));
                    }}
                  />
                </label>
                <label class="eridu-inline-num-field">
                  <span>compute_price</span>
                  <input
                    type="number"
                    min={0}
                    max={5000}
                    step={10}
                    value={computePrice}
                    onInput={(e) => {
                      const val = Number(e.currentTarget.value);
                      if (Number.isFinite(val)) setComputePrice(Math.max(0, Math.min(5000, Math.round(val))));
                    }}
                  />
                </label>
                <button
                  type="button"
                  class="eridu-live-btn"
                  data-testid="econ-apply-switches"
                  disabled={econBusy}
                  onClick={() => {
                    void (async () => {
                      if (!sessionToken) {
                        setEconError("Local write session token unavailable.");
                        return;
                      }
                      setEconBusy(true);
                      setEconError(null);
                      setEconNotice(null);
                      const updates: Array<{ field: "bank_bonus" | "compute_price" | "shared_actions"; value: number }> = [
                        { field: "bank_bonus", value: bankBonus },
                        { field: "shared_actions", value: sharedActions },
                        { field: "compute_price", value: computePrice },
                      ];
                      for (const u of updates) {
                        const res = await submitEconomyMutation(game.game_id, sessionToken, {
                          kind: "switch_override",
                          field: u.field,
                          value: u.value,
                        });
                        if (!res.ok) {
                          setEconBusy(false);
                          setEconError(res.error);
                          return;
                        }
                      }
                      setEconBusy(false);
                      setEconNotice(
                        `Updated rule switches (bank_bonus=${bankBonus}, shared_actions=${sharedActions}, compute_price=${computePrice}).`,
                      );
                      onMutated();
                      const fresh = await fetchLiveEconomy(game.game_id);
                      if (fresh.ok) setEconomy(fresh.economy);
                    })();
                  }}
                >
                  Apply Switches
                </button>
              </div>
            </section>

            {/* Section 3: Spawn Bonus Trader Wave */}
            <section class="eridu-econ-section" aria-label="Spawn bonus trader wave">
              <div class="eridu-econ-sec-head">
                <h3>Spawn Bonus Trader Wave</h3>
                <span>Inject a harbor merchant arrival</span>
              </div>
              <div class="eridu-econ-grid">
                <label class="eridu-play-field">
                  <span>Good</span>
                  <select
                    value={waveGood}
                    onChange={(e) =>
                      setWaveGood(e.currentTarget.value as Exclude<LiveEconomyResource, "coin">)
                    }
                  >
                    {TRADE_GOODS.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label class="eridu-play-field">
                  <span>Quantity</span>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={waveQty}
                    onInput={(e) => {
                      const val = Number(e.currentTarget.value);
                      if (Number.isFinite(val)) setWaveQty(Math.max(1, Math.min(500, Math.round(val))));
                    }}
                  />
                </label>
                <label class="eridu-play-field">
                  <span>Coin Reward</span>
                  <input
                    type="number"
                    min={10}
                    max={5000}
                    step={25}
                    value={waveReward}
                    onInput={(e) => {
                      const val = Number(e.currentTarget.value);
                      if (Number.isFinite(val)) setWaveReward(Math.max(10, Math.min(5000, Math.round(val))));
                    }}
                  />
                </label>
              </div>
              <div class="eridu-econ-action-row" style="justify-content:flex-end;">
                <button
                  type="button"
                  class="eridu-live-btn"
                  data-testid="econ-spawn-wave"
                  disabled={econBusy}
                  onClick={() =>
                    void applyMutation(
                      {
                        kind: "spawn_trader",
                        good: waveGood,
                        qty: waveQty,
                        reward_coin: waveReward,
                      },
                      `Spawned bonus trader wave: ${waveQty} ${waveGood} for ${waveReward} coin.`,
                    )
                  }
                >
                  Spawn Trader Wave
                </button>
              </div>
            </section>

            {econError && (
              <div class="eridu-decree-preview is-blocked" role="alert">
                {econError}
              </div>
            )}
            {econNotice && (
              <div class="eridu-decree-preview" role="status" data-testid="econ-mutation-feedback">
                {econNotice}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
