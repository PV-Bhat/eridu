import { useEffect, useRef, useState } from "preact/hooks";
import {
  computeNextDeliveryDay,
  formatLiveSeatStatus,
  LOCAL_SECRET_RE,
  localQuickScrub,
  previewDecreeText,
  sendGameControl,
  submitDecree,
  withdrawDecreeApi,
  type DecreeScrubPreview,
  type LiveDecreeRecord,
  type LiveGameSnapshot,
} from "./live-client";
import { soundscape } from "../soundscape";
import "./live-game.css";

export interface DecreeDeskProps {
  seat: string;
  nickname: string;
  game: LiveGameSnapshot;
  sessionToken: string | null;
  seatNicknames: ReadonlyMap<string, string>;
  onDecreeChanged: () => void;
}

export function DecreeDesk({
  seat,
  nickname,
  game,
  sessionToken,
  seatNicknames,
  onDecreeChanged,
}: DecreeDeskProps) {
  const [draft, setDraft] = useState("");
  const [preview, setPreview] = useState<DecreeScrubPreview | null>(null);
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const openSinceRef = useRef<number | null>(null);
  const heldByDeskRef = useRef(false);

  const canSendDecrees = game.condition === "human_guided" || game.condition === "agent_arena";
  const isFinished = game.state === "FINAL" || game.state === "STOPPED";
  const awakeTomorrow = game.awake_tomorrow.includes(seat);
  const nextDeliveryDay = computeNextDeliveryDay(game);
  const statusLine = formatLiveSeatStatus(
    seat,
    nickname,
    game.seat_status[seat],
    (peer) => seatNicknames.get(peer) ?? peer,
  );

  useEffect(() => {
    return () => {
      if (heldByDeskRef.current && sessionToken) {
        heldByDeskRef.current = false;
        void sendGameControl(game.game_id, sessionToken, "composer_close");
      }
    };
  }, [game.game_id, sessionToken]);

  const previewReqIdRef = useRef(0);
  useEffect(() => {
    const reqId = ++previewReqIdRef.current;
    const trimmed = draft.trim();
    if (!trimmed) {
      setPreview(null);
      return;
    }
    const localBlocked = LOCAL_SECRET_RE.test(draft);
    if (localBlocked) {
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
        if (alive && res && previewReqIdRef.current === reqId) setPreview(res);
      });
    }, 80);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [draft, game.game_id, sessionToken]);

  const handleFocus = () => {
    if (openSinceRef.current == null) openSinceRef.current = performance.now();
    if (!heldByDeskRef.current && sessionToken && !isFinished) {
      heldByDeskRef.current = true;
      void sendGameControl(game.game_id, sessionToken, "composer_open");
    }
  };

  const handleBlur = () => {
    if (heldByDeskRef.current && sessionToken && draft.trim().length === 0) {
      heldByDeskRef.current = false;
      void sendGameControl(game.game_id, sessionToken, "composer_close");
    }
  };

  const handleSend = async () => {
    if (!sessionToken || !draft.trim() || preview?.blocked || preview?.over_limit) return;
    setSending(true);
    setError(null);
    setFeedback(null);
    const composeSeconds =
      openSinceRef.current != null
        ? Math.round(((performance.now() - openSinceRef.current) / 1000) * 10) / 10
        : undefined;
    const deliveryDayAtSubmit = nextDeliveryDay;
    const res = await submitDecree(game.game_id, sessionToken, seat, draft, composeSeconds);
    setSending(false);
    if (!res.ok) {
      setError(
        res.blocked
          ? `Blocked: secret detected (${(res.secretCategories ?? []).join(", ") || "secret"}). Remove it before sending.`
          : res.error,
      );
      return;
    }
    setDraft("");
    setPreview(null);
    openSinceRef.current = null;
    soundscape.playWaxSeal();
    setFeedback(
      awakeTomorrow
        ? `Queued ${res.decree.id}. Delivers at dawn, Day ${deliveryDayAtSubmit}.`
        : `Queued ${res.decree.id}. ${nickname} is asleep and will receive it on wake.`,
    );
    if (heldByDeskRef.current) {
      heldByDeskRef.current = false;
      void sendGameControl(game.game_id, sessionToken, "composer_close");
    }
    onDecreeChanged();
  };

  const deliveryHelperLine = awakeTomorrow
    ? `Next unsealed dawn: Day ${nextDeliveryDay}`
    : `${nickname} is asleep. Delivers when they wake (earliest Day ${nextDeliveryDay}).`;

  const buttonLabel = awakeTomorrow
    ? `Deliver at dawn, Day ${nextDeliveryDay}`
    : `Queue for wake (Day ${nextDeliveryDay}+)`;

  const byteLen = preview ? preview.byte_length : new TextEncoder().encode(draft.trim()).length;
  const isBlocked = Boolean(preview?.blocked || LOCAL_SECRET_RE.test(draft));
  const overLimit = byteLen > 400;

  return (
    <section class="eridu-decree-desk" data-testid="decree-desk" aria-label={`Decree desk for ${nickname}`}>
      <p class="eridu-decree-status" data-testid="decree-seat-status">
        {statusLine}
      </p>

      {canSendDecrees && !isFinished ? (
        <>
          <div class="eridu-decree-head-row">
            <label class="eridu-decree-label" for={`decree-input-${seat}`}>
              Send {nickname} a decree
            </label>
            <span class="eridu-decree-delivery-hint" data-testid="decree-delivery-hint">
              {deliveryHelperLine}
            </span>
          </div>
          <textarea
            id={`decree-input-${seat}`}
            data-testid="decree-input"
            class="eridu-decree-input"
            placeholder={`Write guidance for ${nickname} (max 400 bytes, personal details are scrubbed before delivery)`}
            value={draft}
            onFocus={handleFocus}
            onBlur={handleBlur}
            onInput={(e) => {
              setDraft(e.currentTarget.value);
              setError(null);
              setFeedback(null);
            }}
          />

          {draft.trim().length > 0 && (
            <div
              class={`eridu-decree-preview${isBlocked || overLimit ? " is-blocked" : ""}`}
              data-testid="decree-scrub-preview"
              role={isBlocked ? "alert" : "status"}
            >
              {isBlocked ? (
                <>
                  Blocked: secret detected ({(preview?.secret_categories ?? ["secret"]).join(", ")}). Remove it before sending.
                </>
              ) : overLimit ? (
                <>Too long ({byteLen} / 400 UTF-8 bytes). Shorten the decree.</>
              ) : (
                <>
                  <strong>Delivered text:</strong> {preview?.cleaned ?? localQuickScrub(draft)}
                </>
              )}
            </div>
          )}

          {error && (
            <div class="eridu-decree-preview is-blocked" role="alert">
              {error}
            </div>
          )}
          {feedback && (
            <div class="eridu-decree-preview" role="status" data-testid="decree-sent-feedback">
              {feedback}
            </div>
          )}

          <div class="eridu-decree-foot">
            <span class="eridu-decree-bytes">{byteLen} / 400 bytes</span>
            <button
              type="button"
              data-testid="decree-send-btn"
              class="eridu-live-btn eridu-live-btn--primary"
              disabled={sending || !draft.trim() || isBlocked || overLimit}
              onClick={() => void handleSend()}
            >
              {sending ? "Sending..." : buttonLabel}
            </button>
          </div>
        </>
      ) : (
        <p class="eridu-decree-status">
          {game.condition === "blind_standard"
            ? "Blind standard condition: decrees are disabled."
            : "Decree desk closed."}
        </p>
      )}
    </section>
  );
}

export interface DecreeHistoryListProps {
  seat: string;
  gameId: string;
  sessionToken: string | null;
  decrees: readonly LiveDecreeRecord[];
  onChanged: () => void;
}

export function DecreeHistoryList({
  seat,
  gameId,
  sessionToken,
  decrees,
  onChanged,
}: DecreeHistoryListProps) {
  const mine = decrees.filter((d) => d.seat === seat && d.status !== "withdrawn");
  if (mine.length === 0) return null;

  const handleWithdraw = async (did: string) => {
    if (!sessionToken) return;
    const ok = await withdrawDecreeApi(gameId, sessionToken, did);
    if (ok) onChanged();
  };

  return (
    <div style="margin-bottom:10px;" data-testid="decree-messages-list">
      {mine.map((d) => (
        <div key={d.id} class="eridu-decree-list-item" data-decree-status={d.status}>
          <div class="eridu-decree-list-head">
            <span>
              Decree {d.id} ({d.status === "queued" ? "Queued" : d.status === "delivered" ? `Delivered Day ${d.delivered_day}` : d.status === "expired" ? "Expired" : d.status})
            </span>
            {d.status === "queued" && sessionToken && (
              <button
                type="button"
                class="eridu-live-btn"
                style="height:22px;padding:0 6px;font-size:11px;"
                onClick={() => void handleWithdraw(d.id)}
              >
                Withdraw
              </button>
            )}
          </div>
          <div>{d.text}</div>
        </div>
      ))}
    </div>
  );
}
