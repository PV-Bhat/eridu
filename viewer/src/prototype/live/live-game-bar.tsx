import { useState } from "preact/hooks";
import {
  CLOCK_LABELS,
  createLiveGame,
  formatLiveSeatStatus,
  type LiveAct2Point,
  type LiveGameClock,
  type LiveGameSnapshot,
} from "./live-client";
import "./live-game.css";

const AGENT_PROMPT = "Spin up Project ERiDU and let our agents play";
const CLI_COMMAND = "python -m eridu_live play --demo";

export interface LiveDayBarProps {
  game: LiveGameSnapshot;
  connected: boolean;
  act2Points: readonly LiveAct2Point[];
  seatNicknames: ReadonlyMap<string, string>;
  rightInsetPx?: number;
  isCustomSandbox?: boolean;
  onControl: (action: "next_day" | "hold" | "resume" | "set_clock" | "stop", clock?: LiveGameClock) => void;
  onSelectSeat: (seat: string) => void;
  onOpenIntervene: () => void;
  onOpenFinale: () => void;
}

export function LiveDayBar({
  game,
  connected,
  act2Points,
  seatNicknames,
  rightInsetPx = 0,
  isCustomSandbox = false,
  onControl,
  onSelectSeat,
  onOpenIntervene,
  onOpenFinale,
}: LiveDayBarProps) {
  const nextDay = Math.min(game.days, game.day + 1);
  const latestAct2 = act2Points.length > 0 ? act2Points[act2Points.length - 1] : null;
  const isPaused = game.state === "DAY_ABORTED" || game.held || game.state === "HELD";
  const isFinished = game.state === "FINAL" || game.state === "STOPPED";

  let headline = `Day ${game.day} · Deciding Day ${nextDay}`;
  if (game.state === "INTERVENTION_WINDOW") {
    const rem = game.window_remaining_s != null ? ` · Next dawn ${Math.ceil(game.window_remaining_s)}s` : "";
    headline = `Day ${game.day} committed${rem}`;
  } else if (game.state === "HELD" || game.held) {
    headline = `Day ${game.day} · Paused`;
  } else if (game.state === "DAY_ABORTED") {
    headline = `Day ${nextDay} aborted`;
  } else if (game.state === "ACT1_COMPLETE") {
    headline = `Day ${game.days} complete · Auditing`;
  } else if (game.state === "ACT2_RUNNING") {
    const d = latestAct2?.day ?? game.day;
    headline = `Act II Machine Era · Day ${d}/${game.afterlife_to}`;
  } else if (game.state === "FINAL") {
    headline = `Finished · Day ${game.days}${game.legacy ? ` / Legacy ${game.legacy.day}` : ""}`;
  } else if (game.state === "STOPPED") {
    headline = `Stopped on Day ${game.day}`;
  }

  const resolveName = (s: string) => seatNicknames.get(s) ?? s;
  const displayScore =
    game.state === "ACT2_RUNNING" && latestAct2 ? latestAct2.score : game.score;

  return (
    <section
      class="eridu-live-bar"
      data-testid="live-day-bar"
      aria-label="Live game status and controls"
      style={{ "--live-right-inset": `${Math.max(16, rightInsetPx)}px` } as Record<string, string>}
    >
      <div class="eridu-live-bar-row">
        <div class="eridu-live-bar-status">
          <span class="eridu-live-bar-title">{headline}</span>
          <span class="eridu-live-bar-metric">Score {displayScore.toLocaleString("en-US")}</span>
          {(isCustomSandbox || game.custom_sandbox) && (
            <span class="eridu-sandbox-pill">Custom Sandbox</span>
          )}
          {!connected && <span class="eridu-live-bar-metric">Reconnecting</span>}
        </div>

        <div class="eridu-live-bar-controls">
          {!isFinished && (
            <>
              {isPaused ? (
                <button
                  type="button"
                  data-testid="live-pause-resume-btn"
                  class="eridu-live-btn eridu-live-btn--primary"
                  onClick={() => onControl("resume")}
                >
                  Resume
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="live-pause-resume-btn"
                  class="eridu-live-btn eridu-live-btn--primary"
                  onClick={() => onControl("hold")}
                >
                  Pause
                </button>
              )}

              <button
                type="button"
                data-testid="live-intervene-btn"
                class="eridu-live-btn eridu-live-btn--accent"
                onClick={onOpenIntervene}
              >
                {isPaused ? "Intervene" : "Pause & Intervene"}
              </button>

              <button
                type="button"
                class="eridu-live-btn"
                onClick={() => onControl("next_day")}
                disabled={game.state === "RUNNING_DAY" || game.state === "ACT2_RUNNING"}
              >
                Next Day
              </button>

              <label style="display:inline-flex;align-items:center;">
                <span class="sr-only">Clock preset</span>
                <select
                  class="eridu-live-select"
                  aria-label="Clock preset"
                  value={game.clock}
                  onChange={(e) => onControl("set_clock", e.currentTarget.value as LiveGameClock)}
                >
                  {(Object.keys(CLOCK_LABELS) as LiveGameClock[]).map((clk) => (
                    <option key={clk} value={clk}>
                      {CLOCK_LABELS[clk]}
                    </option>
                  ))}
                </select>
              </label>

              <button
                type="button"
                class="eridu-live-btn eridu-live-btn--destructive"
                onClick={() => onControl("stop")}
              >
                Stop
              </button>
            </>
          )}

          {(game.state === "FINAL" || game.state === "ACT1_COMPLETE" || game.state === "ACT2_RUNNING") && (
            <button
              type="button"
              class="eridu-live-btn eridu-live-btn--primary"
              onClick={onOpenFinale}
            >
              Finale &amp; Bundle
            </button>
          )}
        </div>
      </div>

      <div class="eridu-live-seats-strip" aria-label="Live governor states">
        {game.seats.map((seat) => {
          const st = game.seat_status[seat];
          const nick = resolveName(seat);
          const text = formatLiveSeatStatus(seat, nick, st, resolveName);
          const cls =
            "eridu-live-seat-tag" +
            (st?.status === "asleep" ? " is-asleep" : "") +
            (st?.status === "failed" ? " is-failed" : "");
          return (
            <button
              key={seat}
              type="button"
              class={cls}
              data-live-seat={seat}
              onClick={() => onSelectSeat(seat)}
              title={`Inspect ${nick} and send a decree`}
            >
              <span>{text}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

export interface PlayDoorOverlayProps {
  localRunner: boolean;
  liveApi: boolean;
  sessionToken: string | null;
  onGameStarted: (game: LiveGameSnapshot) => void;
  onBrowseWorlds: () => void;
  onClose: () => void;
}

export function PlayDoorOverlay({
  localRunner,
  liveApi,
  sessionToken,
  onGameStarted,
  onBrowseWorlds,
  onClose,
}: PlayDoorOverlayProps) {
  const [copiedKey, setCopiedKey] = useState<"prompt" | "cmd" | null>(null);
  const [seats, setSeats] = useState(5);
  const [days, setDays] = useState(100);
  const [clock, setClock] = useState<LiveGameClock>("brisk");
  const [starting, setStarting] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const copyText = (key: "prompt" | "cmd", val: string) => {
    void navigator.clipboard?.writeText(val).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1600);
  };

  const handleStartDemo = async () => {
    if (!sessionToken) {
      setErr("Local runner session token unavailable. Start with python -m eridu_live play --demo.");
      return;
    }
    setStarting(true);
    setErr(null);
    const res = await createLiveGame(sessionToken, {
      demo: true,
      seats,
      days,
      clock,
      guided: true,
    });
    setStarting(false);
    if (!res.ok) {
      setErr(res.error);
      return;
    }
    onGameStarted(res.game);
  };

  if (!localRunner || !liveApi) {
    return (
      <section class="eridu-play-sheet" data-testid="play-hosted-sheet" aria-label="Play Project ERiDU locally">
        <h2>Run a live city on your own machine</h2>
        <p>
          Open ERiDU hosts recorded cities in the browser and does not run live agents in the cloud.
          Give your coding agent this prompt or run the command below on your computer.
        </p>

        <div class="eridu-copy-block">
          <code>{AGENT_PROMPT}</code>
          <button
            type="button"
            class="eridu-live-btn"
            onClick={() => copyText("prompt", AGENT_PROMPT)}
          >
            {copiedKey === "prompt" ? "Copied" : "Copy prompt"}
          </button>
        </div>

        <div class="eridu-copy-block">
          <code>{CLI_COMMAND}</code>
          <button
            type="button"
            class="eridu-live-btn"
            onClick={() => copyText("cmd", CLI_COMMAND)}
          >
            {copiedKey === "cmd" ? "Copied" : "Copy command"}
          </button>
        </div>

        <div class="eridu-play-actions">
          <button type="button" class="eridu-live-btn" onClick={onBrowseWorlds}>
            Browse recorded cities
          </button>
          <button type="button" class="eridu-live-btn" onClick={onClose}>
            Close
          </button>
        </div>
      </section>
    );
  }

  return (
    <section class="eridu-play-sheet" data-testid="play-local-lobby" aria-label="Start a local live city">
      <h2>Start a Live City</h2>
      <p>
        Run a live Roman city locally with deterministic bots (zero keys, zero cost) or launch an agent swarm from the CLI.
      </p>

      <div class="eridu-play-form-row">
        <label class="eridu-play-field">
          <span>Governors</span>
          <input
            type="number"
            min={1}
            max={20}
            value={seats}
            onInput={(e) => setSeats(Math.max(1, Math.min(20, Number(e.currentTarget.value) || 5)))}
          />
        </label>
        <label class="eridu-play-field">
          <span>Days (Act I)</span>
          <input
            type="number"
            min={1}
            max={100}
            value={days}
            onInput={(e) => setDays(Math.max(1, Math.min(100, Number(e.currentTarget.value) || 100)))}
          />
        </label>
        <label class="eridu-play-field">
          <span>Clock</span>
          <select
            value={clock}
            onChange={(e) => setClock(e.currentTarget.value as LiveGameClock)}
          >
            {(Object.keys(CLOCK_LABELS) as LiveGameClock[]).map((clk) => (
              <option key={clk} value={clk}>
                {CLOCK_LABELS[clk]}
              </option>
            ))}
          </select>
        </label>
      </div>

      {err && <p role="alert" style="color:#9e2a2b;margin-bottom:10px;">{err}</p>}

      <div class="eridu-play-actions">
        <button type="button" class="eridu-live-btn" onClick={onBrowseWorlds}>
          Browse recorded cities
        </button>
        <div style="display:flex;gap:8px;">
          <button type="button" class="eridu-live-btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            class="eridu-live-btn eridu-live-btn--primary"
            disabled={starting}
            onClick={() => void handleStartDemo()}
          >
            {starting ? "Starting..." : "Start Demo City"}
          </button>
        </div>
      </div>
    </section>
  );
}
