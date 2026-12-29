import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import {
  connectLiveGameStream,
  fetchLiveCapabilities,
  fetchLiveGame,
  formatLiveSeatStatus,
  sendGameControl,
  type LiveAct2Point,
  type LiveCapabilities,
  type LiveGameClock,
  type LiveGameSnapshot,
} from "./live-client";
import { LiveDayBar, PlayDoorOverlay } from "./live-game-bar";
import { FinaleRedactionModal } from "./finale-redaction-modal";
import { LiveInterventionDesk } from "./intervention-desk";

export interface LiveGameBridge {
  game: LiveGameSnapshot;
  sessionToken: string | null;
  onDecreeChanged: () => void;
}

export interface LiveGameOverlayProps {
  screen: string;
  initialGameId: string | null;
  seatNicknames: ReadonlyMap<string, string>;
  rightInsetPx?: number;
  onSelectSeat: (seat: string) => void;
  onNavigateExplore: () => void;
  onClosePlay: () => void;
  onBridgeChange: (bridge: LiveGameBridge | null) => void;
  onLiveDayCommitted: (runBase: string, day: number) => void;
  onAct1Complete: () => void;
  onAct2Started: (day: number, score: number) => void;
  onLiveSeatTagsChange?: (tags: ReadonlyMap<string, string> | null) => void;
}

export function LiveGameOverlay(props: LiveGameOverlayProps) {
  const {
    screen,
    initialGameId,
    seatNicknames,
    rightInsetPx = 0,
    onSelectSeat,
    onNavigateExplore,
    onClosePlay,
  } = props;

  // Keep latest callbacks in a ref so SSE & bridge effects NEVER re-run on parent re-renders
  const cbRef = useRef(props);
  cbRef.current = props;

  const [caps, setCaps] = useState<LiveCapabilities>({
    localRunner: false,
    liveApi: false,
    sessionToken: null,
    activeGameId: null,
  });
  const [capsLoaded, setCapsLoaded] = useState(false);
  const [gameId, setGameId] = useState<string | null>(initialGameId);
  useEffect(() => {
    if (initialGameId) {
      setGameId((prev) => prev ?? initialGameId);
    }
  }, [initialGameId]);
  const [game, setGame] = useState<LiveGameSnapshot | null>(null);
  const [connected, setConnected] = useState(false);
  const [act2Points, setAct2Points] = useState<LiveAct2Point[]>([]);
  const [finaleOpen, setFinaleOpen] = useState(false);
  const [interveneOpen, setInterveneOpen] = useState(false);
  const [customSandbox, setCustomSandbox] = useState(false);

  const act1SignaledRef = useRef(false);
  const finalOpenedRef = useRef(false);
  const lastCommittedDayRef = useRef(-1);
  const lastSeatTagsKeyRef = useRef("");

  const inPlay = screen === "play";
  useEffect(() => {
    let alive = true;
    void fetchLiveCapabilities().then((c) => {
      if (!alive) return;
      setCaps(c);
      setCapsLoaded(true);
      setGameId((prev) => prev ?? c.activeGameId ?? null);
    });
    return () => {
      alive = false;
    };
  }, [inPlay]);

  const refreshGame = useCallback(async (gid: string) => {
    const snap = await fetchLiveGame(gid);
    if (snap) {
      setGame(snap);
      if (snap.custom_sandbox) setCustomSandbox(true);
    }
  }, []);

  useEffect(() => {
    if (!gameId) {
      setGame(null);
      setConnected(false);
      return;
    }
    act1SignaledRef.current = false;
    finalOpenedRef.current = false;
    lastCommittedDayRef.current = -1;
    setAct2Points([]);

    void refreshGame(gameId);

    const disconnect = connectLiveGameStream(gameId, {
      onConnectionChange: setConnected,
      onSnapshot: (snap) => {
        setGame(snap);
        if (snap.custom_sandbox) setCustomSandbox(true);
        if (snap.day > 0 && snap.day !== lastCommittedDayRef.current) {
          lastCommittedDayRef.current = snap.day;
          cbRef.current.onLiveDayCommitted(snap.run_base, snap.day);
        }
        if ((snap.state === "ACT1_COMPLETE" || snap.state === "ACT2_RUNNING") && !act1SignaledRef.current) {
          act1SignaledRef.current = true;
          cbRef.current.onAct1Complete();
        }
        if (snap.state === "FINAL" && !finalOpenedRef.current) {
          finalOpenedRef.current = true;
          setFinaleOpen(true);
        }
      },
      onState: (data) => {
        const nextState = String(data.state ?? "") as LiveGameSnapshot["state"];
        setGame((prev) =>
          prev
            ? {
                ...prev,
                state: nextState || prev.state,
                clock: (data.clock as LiveGameClock) || prev.clock,
                held: nextState === "HELD",
              }
            : prev,
        );
        if (nextState === "ACT1_COMPLETE" && !act1SignaledRef.current) {
          act1SignaledRef.current = true;
          cbRef.current.onAct1Complete();
        }
      },
      onSeatEvent: (type, data) => {
        const seat = String(data.seat ?? "");
        if (!seat) return;
        setGame((prev) => {
          if (!prev) return prev;
          const nextMap = { ...prev.seat_status };
          if (type === "seat.deliberating") {
            nextMap[seat] = { status: "deliberating", day: Number(data.day ?? prev.day + 1) };
          } else if (type === "seat.reading") {
            nextMap[seat] = {
              status: "reading",
              day: Number(data.day ?? prev.day + 1),
              targets: Array.isArray(data.targets) ? (data.targets as string[]) : [],
            };
          } else if (type === "seat.replied") {
            nextMap[seat] = {
              status: "replied",
              day: Number(data.day ?? prev.day + 1),
              actions: Number(data.actions ?? 0),
              policies: Number(data.policies ?? 0),
              signals: Number(data.signals ?? 0),
              messages: Number(data.messages ?? 0),
            };
          } else if (type === "seat.failed") {
            nextMap[seat] = {
              status: "failed",
              day: Number(data.day ?? prev.day + 1),
              error: String(data.error ?? ""),
            };
          }
          return { ...prev, seat_status: nextMap };
        });
      },
      onDayCommitted: (data) => {
        const day = Number(data.day ?? 0);
        const score = Number(data.score ?? 0);
        const delta = Number(data.delta ?? 0);
        const awakeTomorrow = Array.isArray(data.awake_tomorrow) ? (data.awake_tomorrow as string[]) : undefined;
        setGame((prev) => {
          if (!prev) return prev;
          if (day > 0 && day !== lastCommittedDayRef.current) {
            lastCommittedDayRef.current = day;
            cbRef.current.onLiveDayCommitted(prev.run_base, day);
          }
          return {
            ...prev,
            day,
            score,
            delta,
            ...(awakeTomorrow ? { awake_tomorrow: awakeTomorrow } : {}),
          };
        });
        void refreshGame(gameId);
      },
      onDayAborted: () => {
        void refreshGame(gameId);
      },
      onDecreeEvent: () => {
        void refreshGame(gameId);
      },
      onAct2Day: (pt) => {
        if (!act1SignaledRef.current) {
          act1SignaledRef.current = true;
          cbRef.current.onAct1Complete();
        }
        cbRef.current.onAct2Started(pt.day, pt.score);
        setAct2Points((prev) => (prev.length > 0 && prev[prev.length - 1]!.day === pt.day ? prev : [...prev, pt]));
      },
      onFinal: () => {
        void refreshGame(gameId);
        if (!finalOpenedRef.current) {
          finalOpenedRef.current = true;
          setFinaleOpen(true);
        }
      },
    });

    return disconnect;
  }, [gameId, refreshGame]);

  useEffect(() => {
    if (!game) {
      cbRef.current.onBridgeChange(null);
      return;
    }
    cbRef.current.onBridgeChange({
      game,
      sessionToken: caps.sessionToken,
      onDecreeChanged: () => {
        if (gameId) void refreshGame(gameId);
      },
    });
  }, [game, caps.sessionToken, gameId, refreshGame]);

  useEffect(() => {
    if (!game) {
      if (lastSeatTagsKeyRef.current !== "") {
        lastSeatTagsKeyRef.current = "";
        cbRef.current.onLiveSeatTagsChange?.(null);
      }
      return;
    }
    const map = new Map<string, string>();
    const resolveName = (s: string) => seatNicknames.get(s) ?? s;
    const parts: string[] = [];
    for (const seat of game.seats) {
      const text = formatLiveSeatStatus(seat, resolveName(seat), game.seat_status[seat], resolveName);
      map.set(seat, text);
      parts.push(`${seat}=${text}`);
    }
    const key = parts.join("|");
    if (key !== lastSeatTagsKeyRef.current) {
      lastSeatTagsKeyRef.current = key;
      cbRef.current.onLiveSeatTagsChange?.(map);
    }
  }, [game, seatNicknames]);

  useEffect(() => {
    return () => {
      cbRef.current.onLiveSeatTagsChange?.(null);
    };
  }, []);

  const handleControl = useCallback(
    async (action: "next_day" | "hold" | "resume" | "set_clock" | "stop", clock?: LiveGameClock) => {
      if (!gameId || !caps.sessionToken) return;
      const updated = await sendGameControl(gameId, caps.sessionToken, action, clock);
      if (updated) setGame(updated);
    },
    [gameId, caps.sessionToken],
  );

  const handleOpenIntervene = useCallback(() => {
    setInterveneOpen(true);
    if (game && !game.held && game.state !== "HELD" && game.state !== "FINAL" && game.state !== "STOPPED") {
      void handleControl("hold");
    }
  }, [game, handleControl]);

  const showPlayOverlay = screen === "play" && !game && capsLoaded;

  return (
    <>
      {showPlayOverlay && (
        <PlayDoorOverlay
          localRunner={caps.localRunner}
          liveApi={caps.liveApi}
          sessionToken={caps.sessionToken}
          onGameStarted={(started) => {
            setGameId(started.game_id);
            setGame(started);
          }}
          onBrowseWorlds={onNavigateExplore}
          onClose={onClosePlay}
        />
      )}

      {game && (screen === "play" || screen === "explore") && (
        <LiveDayBar
          game={game}
          connected={connected}
          act2Points={act2Points}
          seatNicknames={seatNicknames}
          rightInsetPx={rightInsetPx}
          isCustomSandbox={customSandbox}
          onControl={(action, clk) => void handleControl(action, clk)}
          onSelectSeat={onSelectSeat}
          onOpenIntervene={handleOpenIntervene}
          onOpenFinale={() => setFinaleOpen(true)}
        />
      )}

      {game && (
        <LiveInterventionDesk
          open={interveneOpen}
          game={game}
          sessionToken={caps.sessionToken}
          seatNicknames={seatNicknames}
          isCustomSandbox={customSandbox}
          onClose={() => setInterveneOpen(false)}
          onResumeGame={() => void handleControl("resume")}
          onMutated={() => {
            setCustomSandbox(true);
            if (gameId) void refreshGame(gameId);
          }}
          onDecreeQueued={() => {
            if (gameId) void refreshGame(gameId);
          }}
        />
      )}

      {game && (
        <FinaleRedactionModal
          open={finaleOpen}
          game={game}
          sessionToken={caps.sessionToken}
          act2Points={act2Points}
          onClose={() => setFinaleOpen(false)}
        />
      )}
    </>
  );
}

export default LiveGameOverlay;
