import { useState } from "preact/hooks";
import type { InfoView } from "../types";
import "./curiosity-cards.css";

export interface CuriosityQuest {
  readonly id: string;
  readonly prompt: string;
  readonly hint: string;
  readonly targetRun: string;
  readonly targetDay: number;
  readonly targetEra: "act1" | "act2";
  readonly targetLens: InfoView;
  readonly openPanel?: "board" | "messages";
  readonly foundNote: string;
  readonly checkFound: (ctx: CuriosityRuntimeContext) => boolean;
}

export interface CuriosityRuntimeContext {
  readonly runName: string;
  readonly day: number;
  readonly era: "act1" | "act2";
  readonly selectedSeat: string | null;
  readonly lens: InfoView;
}

export const CURIOSITY_QUESTS: readonly CuriosityQuest[] = [
  {
    id: "bricks-to-bread",
    prompt: "Eleven governors chose bricks on Day 1. Nobody chose bread. Who changed their mind?",
    hint: "See who switched to bread on Day 2.",
    targetRun: "astra-castle-n20-02",
    targetDay: 2,
    targetEra: "act1",
    targetLens: "agents",
    openPanel: "board",
    foundNote: "Agent-15 switched to bread after Agent-1 sent a rota.",
    checkFound: (c) =>
      c.runName === "astra-castle-n20-02" &&
      (c.selectedSeat === "Agent-1" || c.selectedSeat === "Agent-15" || c.selectedSeat === "Agent-16"),
  },
  {
    id: "timber-race",
    prompt: "Nine agents sent the same 29 timber. Who got there first?",
    hint: "Jump to Day 43 and inspect who finished the town hall before 8 others were turned away.",
    targetRun: "astra-castle-n20-02",
    targetDay: 43,
    targetEra: "act1",
    targetLens: "agents",
    foundNote: "Agent-14 delivered first (d43:e93); eight duplicate deliveries were refused.",
    checkFound: (c) => c.runName === "astra-castle-n20-02" && c.day === 43 && c.selectedSeat === "Agent-14",
  },
  {
    id: "nobody-woke",
    prompt: "Find the one day nobody woke up.",
    hint: "Scrub forward from Day 40 in the Awake lens until all 20 seals go dark.",
    targetRun: "astra-castle-n20-02",
    targetDay: 40,
    targetEra: "act1",
    targetLens: "awake",
    foundNote: "Day 45: zero agents woken, 447 automated rules fired, city grew 7.2%.",
    checkFound: (c) => c.runName === "astra-castle-n20-02" && c.day === 45,
  },
  {
    id: "asleep-trader",
    prompt: "Day 13's busiest automatic trader was asleep. Who was it?",
    hint: "Open Day 13 in the Trade lens and click the quiet top hub.",
    targetRun: "astra-castle-n20-02",
    targetDay: 13,
    targetEra: "act1",
    targetLens: "trade",
    foundNote: "Agent-20 led automatic trade on Day 13 with zero LLM wakes.",
    checkFound: (c) => c.runName === "astra-castle-n20-02" && c.day === 13 && c.selectedSeat === "Agent-20",
  },
  {
    id: "day167-overtake",
    prompt: "This city was losing on Day 100. When does it take the lead?",
    hint: "Switch to AI off (101-400) in the Score lens and scrub past Day 160.",
    targetRun: "astra-castle-n20-02",
    targetDay: 100,
    targetEra: "act2",
    targetLens: "score",
    foundNote: "Day 167: seed 2 passes seed 1 (113.97M vs 113.69M) with zero AI calls.",
    checkFound: (c) => c.runName === "astra-castle-n20-02" && c.era === "act2" && c.day >= 167,
  },
  {
    id: "only-reversal",
    prompt: "Find the only city in 199 worlds that went backwards.",
    hint: "Open Gemini 4 Neon solo after Day 100 and scrub past Day 129.",
    targetRun: "neon-solo-01-b",
    targetDay: 100,
    targetEra: "act2",
    targetLens: "score",
    foundNote: "neon-solo-01-b peaked on Day 129 (256.8k) and fell for 10 straight days.",
    checkFound: (c) => c.runName === "neon-solo-01-b" && c.era === "act2" && c.day > 129,
  },
];

export interface CuriosityCardsProps {
  readonly visible: boolean;
  readonly runtime: CuriosityRuntimeContext;
  readonly onShowQuest: (quest: CuriosityQuest) => void;
}

/** Quests describe one recorded city, so a prompt is only true while that city is open. */
export function questsForRun(runName: string): readonly CuriosityQuest[] {
  return CURIOSITY_QUESTS.filter((q) => q.targetRun === runName);
}

const DISMISS_KEY = "eridu.curiosity.dismissed";

export function CuriosityCards({ visible, runtime, onShowQuest }: CuriosityCardsProps) {
  const quests = questsForRun(runtime.runName);
  const [cursor, setCursor] = useState({ runName: runtime.runName, index: 0 });
  // A new city starts at its first quest, in the same render that shows it.
  const index = cursor.runName === runtime.runName && cursor.index < quests.length ? cursor.index : 0;
  const [dismissed, setDismissed] = useState(() => {
    try {
      return typeof sessionStorage !== "undefined" && sessionStorage.getItem(DISMISS_KEY) === "1";
    } catch {
      return false;
    }
  });

  if (!visible || quests.length === 0) return null;

  if (dismissed) {
    return (
      <button
        type="button"
        class="curiosity-reopen"
        data-testid="curiosity-reopen"
        onClick={() => {
          setDismissed(false);
          try {
            sessionStorage.removeItem(DISMISS_KEY);
          } catch {
            /* ignore */
          }
        }}
      >
        Explore prompt ({index + 1}/{quests.length})
      </button>
    );
  }

  const quest = quests[index]!;
  const found = quest.checkFound(runtime);

  return (
    <aside
      class={`curiosity-card${found ? " is-found" : ""}`}
      aria-label="Guided exploration prompt"
      data-testid="curiosity-card"
      data-quest-id={quest.id}
      data-found={found ? "true" : "false"}
    >
      <div class="curiosity-head">
        <span class="curiosity-kicker">
          {found ? "Spotted" : `Look closer · ${index + 1} of ${quests.length}`}
        </span>
        <button
          type="button"
          class="curiosity-close"
          aria-label="Hide exploration prompt"
          onClick={() => {
            setDismissed(true);
            try {
              sessionStorage.setItem(DISMISS_KEY, "1");
            } catch {
              /* ignore */
            }
          }}
        >
          ×
        </button>
      </div>
      <p class="curiosity-prompt">{quest.prompt}</p>
      <p class="curiosity-note">{found ? quest.foundNote : quest.hint}</p>
      <div class="curiosity-actions">
        <button
          type="button"
          class="curiosity-btn curiosity-btn--primary"
          data-testid="curiosity-show-me"
          onClick={() => onShowQuest(quest)}
        >
          Show me
        </button>
        <button
          type="button"
          class="curiosity-btn"
          data-testid="curiosity-next"
          onClick={() => setCursor({ runName: runtime.runName, index: (index + 1) % quests.length })}
        >
          Next
        </button>
      </div>
    </aside>
  );
}
