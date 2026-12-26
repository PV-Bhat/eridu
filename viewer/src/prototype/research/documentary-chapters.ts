import type { ShowcaseCameraPreset } from "../scene";
import {
  COORDINATION_EVIDENCE as evidence,
  HEADCOUNT_MODELS,
  HEADCOUNT_TOTALS as totals,
  OVERSIGHT_EVIDENCE as oversight,
  PROMISE_GAP as gap,
  SCALING_PARADOX as paradox,
  TWIN_CITIES as twins,
} from "../platform/headcount-bench-data";

export type DocumentaryLens = "city" | "agents" | "trade" | "policies" | "signals" | "awake" | "score";

export const DOCUMENTARY_LENSES: readonly { readonly id: DocumentaryLens; readonly label: string }[] = [
  { id: "city", label: "City" },
  { id: "agents", label: "Agents" },
  { id: "trade", label: "Trade" },
  { id: "policies", label: "Policies" },
  { id: "signals", label: "Signals" },
  { id: "awake", label: "Awake" },
  { id: "score", label: "Score" },
];

export type DocumentaryVisualId =
  | "economy-loop"
  | "governor-roster"
  | "trade-flow"
  | "policy-anatomy"
  | "two-act-protocol"
  | "parity-bars"
  | "horizon-crossover"
  | "labor-vs-capital"
  | "solo-vs-retention"
  | "retention-ladder"
  | "compact-transfer"
  | "institutionalization-early"
  | "institutionalization-late"
  | "permutation-null"
  | "code-reuse-graft"
  | "twin-day-100"
  | "twin-overtake"
  | "lights-out-state"
  | "deadline-shapley"
  | "dark-execution-gap"
  | "ast-observability"
  | "promise-gap"
  | "governance-cost"
  | "secret-orders";

export interface CameraMotion {
  readonly orbitDegPerSec?: number;
  readonly yawOffsetDeg?: number;
  readonly distanceScale?: number;
}

export type DocumentaryCamera =
  | (CameraMotion & { readonly preset: ShowcaseCameraPreset })
  | (CameraMotion & { readonly seat: string });

export interface BeatCurtain {
  /** The renderer always draws the City on the left of the curtain, so only the right side is a choice. */
  readonly rightView: DocumentaryLens;
  readonly ratio: number;
  readonly label: string;
  /** Seconds the beat's own lens fills the frame before the curtain moves. */
  readonly holdSec?: number;
}

export interface DocumentaryBeat {
  readonly id: string;
  readonly title: string;
  readonly kicker: string;
  readonly narration: string;
  readonly metric: { readonly label: string; readonly value: string; readonly delta?: string };
  readonly durationSec: number;
  readonly runId: string;
  readonly compareRunId?: string;
  readonly day: number;
  readonly era: "act1" | "act2";
  readonly lens: DocumentaryLens;
  readonly curtain?: BeatCurtain;
  readonly camera: DocumentaryCamera;
  readonly visualId: DocumentaryVisualId;
  readonly cue?: "shutoff";
}

export interface DocumentaryChapter {
  readonly id: "intro" | "scaling" | "models" | "networks" | "case-study" | "oversight";
  readonly number: string;
  readonly shortTitle: string;
  readonly title: string;
  readonly question: string;
  readonly beats: readonly DocumentaryBeat[];
}

const model = (id: string) => HEADCOUNT_MODELS.find((m) => m.id === id)!;
const { reuse, deadline, hubNull, attention, framing } = evidence;
const [talk, web] = evidence.institutions.channels;
const [gapFrom, gapTo] = [gap.bySeats[0], gap.bySeats[4]];
const secretOrders = oversight.refusals.reduce((sum, r) => sum + r.runs, 0);
const count = (n: number) => n.toLocaleString("en-US");

export const DOCUMENTARY_CHAPTERS: readonly DocumentaryChapter[] = [
  {
    id: "intro",
    number: "00",
    shortTitle: "Intro",
    title: "Introduction",
    question: "How twenty AIs try to build a city",
    beats: [
      {
        id: "valley",
        title: "A river, some fields and a market",
        kicker: "The valley",
        narration:
          "Each run starts on a stretch of coast like this one. Fields give grain, woods give timber, pits give clay. Workshops turn them into bread, furniture and bricks. Buildings, stock and coin all count toward the city's score.",
        metric: { label: "Goods to make and trade", value: "9", delta: "plus coin" },
        durationSec: 13,
        runId: twins.leaderRunId,
        day: 24,
        era: "act1",
        lens: "city",
        camera: { preset: "overview", orbitDegPerSec: 1.8 },
        visualId: "economy-loop",
      },
      {
        id: "governors",
        title: "Twenty governors, one city",
        kicker: "The agents",
        narration:
          "Twenty copies of the same model share this city. Each one runs its own district. It decides what to build, who to trade with, which rules to write down, and when to sleep.",
        metric: { label: "AI governors", value: "20", delta: "one district each" },
        durationSec: 12,
        runId: twins.leaderRunId,
        day: 36,
        era: "act1",
        lens: "agents",
        camera: { preset: "citadel", orbitDegPerSec: 2.2 },
        visualId: "governor-roster",
      },
      {
        id: "carts",
        title: "The carts keep moving",
        kicker: "Trade",
        narration:
          "Bricks, bread and timber cross the river. Some loads are sent by hand. Others are sent by a rule that a governor wrote earlier. On this day no governor woke up at all, and the carts still moved.",
        metric: { label: "Automatic rules fired, Day 45", value: "447", delta: "0 governors awake" },
        durationSec: 13,
        runId: twins.leaderRunId,
        day: 45,
        era: "act1",
        lens: "trade",
        camera: { preset: "harbor", orbitDegPerSec: 2.0, distanceScale: 1.25 },
        visualId: "trade-flow",
      },
      {
        id: "rules",
        title: "The rules under the marble",
        kicker: "Policy code",
        narration:
          "Pull the skyline back and you can see the rules underneath. A governor writes something like: when I have bricks to spare, sell them. The city then runs that rule every day, even while its author sleeps.",
        metric: { label: "Rules in this city by Day 100", value: String(twins.compiledRules) },
        durationSec: 14,
        runId: twins.leaderRunId,
        day: 70,
        era: "act1",
        lens: "policies",
        curtain: { rightView: "policies", ratio: 0.52, label: "City | Policy Code" },
        camera: { preset: "overview", orbitDegPerSec: 1.8, yawOffsetDeg: 18 },
        visualId: "policy-anatomy",
      },
      {
        id: "two-acts",
        title: "Then we switch them off",
        kicker: "The test",
        narration:
          "For 100 days the models think, trade and build. Then every model is switched off and the city runs for 300 more days. Anything that still works has to work from the rules they left behind.",
        metric: {
          label: "Active days, then unattended",
          value: `${totals.activeDays} + ${totals.continuationDays}`,
        },
        durationSec: 13,
        runId: twins.leaderRunId,
        day: 100,
        era: "act1",
        lens: "awake",
        curtain: { rightView: "awake", ratio: 0.5, label: "City | Awake vs Asleep" },
        camera: { preset: "skyline", orbitDegPerSec: 1.8 },
        visualId: "two-act-protocol",
      },
    ],
  },
  {
    id: "scaling",
    number: "01",
    shortTitle: "Scaling",
    title: "Swarm Scaling & Solo Parity",
    question: "Does adding AIs add up?",
    beats: [
      {
        id: "parity",
        title: "Twenty together against twenty alone",
        kicker: "Solo parity",
        narration:
          "Take one AI working alone and multiply by twenty. Does a real team of twenty match that? For all five models with matched runs, the average team falls short. GPT-6.2 Sol came closest, worth 16.8 soloists.",
        metric: {
          label: "N=20 averages at solo parity",
          value: `${totals.matchedModelsAtParity} / ${totals.matchedModels}`,
          delta: `best ${model("sol").soloEquivalents} / 20`,
        },
        durationSec: 14,
        runId: "sol-castle-n20-01",
        day: 100,
        era: "act1",
        lens: "score",
        camera: { preset: "overview", orbitDegPerSec: 2.0 },
        visualId: "parity-bars",
      },
      {
        id: "outlier",
        title: "One city that did add up",
        kicker: "Early lead, late loss",
        narration:
          "This Gemini 4 Hydrogen city was worth 22.0 of 20 soloists. Six such runs average 18.2. Teams can also lead early: at Day 40, teams of ten were ahead of ten soloists for three models.",
        metric: { label: "This city, solo equivalents", value: "22.0 / 20", delta: "6-run mean 18.2" },
        durationSec: 14,
        runId: "hydrogen-castle-n20-06",
        day: 100,
        era: "act1",
        lens: "city",
        curtain: { rightView: "score", ratio: 0.55, label: "Skyline | Wealth Spires", holdSec: 3 },
        camera: { preset: "skyline", orbitDegPerSec: 1.8 },
        visualId: "horizon-crossover",
      },
      {
        id: "attention",
        title: "Work hard, or write it down",
        kicker: "Attention",
        narration:
          "GPT-6.2 Sol is awake 24.9% of the time and earns 3,149 points per wake. Gemini 4 Helium is awake 98.4% of the time and earns 228.6. Sol's rules do the daily work. Helium does it by hand.",
        metric: {
          label: "Score per wake, Sol and Helium",
          value: `${count(attention.sol.scorePerWake)} / ${attention.helium.scorePerWake}`,
        },
        durationSec: 14,
        runId: "sol-castle-n20-01",
        day: 60,
        era: "act1",
        lens: "awake",
        camera: { preset: "citadel", orbitDegPerSec: 2.4 },
        visualId: "labor-vs-capital",
      },
    ],
  },
  {
    id: "models",
    number: "02",
    shortTitle: "Models",
    title: "Strong vs Weak Models",
    question: "Why the best soloist is not the best teammate",
    beats: [
      {
        id: "soloists",
        title: "Rich alone, slower together",
        kicker: "The paradox",
        narration:
          "Alone, Claude Opus 5.6 makes 4.02M and GPT-6.2 Astra makes 2.64M. In a team they keep 0.61 and 0.65 of that growth rate. Gemini 4 Hydrogen makes very little alone, but in a team it keeps 0.93.",
        metric: { label: "Solo wealth against retention", value: `r = ${paradox.correlation}` },
        durationSec: 14,
        runId: "astra-castle-n10-01",
        day: 100,
        era: "act1",
        lens: "agents",
        camera: { preset: "citadel", orbitDegPerSec: 2.2 },
        visualId: "solo-vs-retention",
      },
      {
        id: "generations",
        title: "A better soloist, the same teammate",
        kicker: "Two versions of Opus",
        narration:
          "This is a Claude Opus 5.5 city. Its successor, Opus 5.6, is 288 times richer alone. In a team, though, the two keep almost the same share of their growth: 0.64 for the old model and 0.61 for the new one.",
        metric: {
          label: "Growth kept, Opus 5.6 and 5.5",
          value: `${model("opus56").retention} / ${model("opus").retention}`,
          delta: `${paradox.opusSoloRatio}x richer alone`,
        },
        durationSec: 14,
        runId: "opus-castle-n20-01",
        day: 100,
        era: "act1",
        lens: "policies",
        curtain: { rightView: "policies", ratio: 0.5, label: "City | Policy Density" },
        camera: { preset: "overview", orbitDegPerSec: 1.8 },
        visualId: "retention-ladder",
      },
      {
        id: "framing",
        title: "Told to cooperate",
        kicker: "Prompts and small models",
        narration:
          "Two Opus 5.5 cities were told to cooperate. They made 2.6 times as much as two that were not. The compact SmolSwarm-9B used 42.7% fewer tokens, but 36 of its 40 runs still trailed replies that do nothing.",
        metric: {
          label: "Cooperative prompt lift",
          value: `${framing.lift}x`,
          delta: `${framing.runsPerArm} runs each`,
        },
        durationSec: 14,
        runId: "opus-contrib-n20-02",
        compareRunId: "opus-castle-n20-01",
        day: 100,
        era: "act1",
        lens: "trade",
        camera: { preset: "harbor", orbitDegPerSec: 2.0, distanceScale: 1.25 },
        visualId: "compact-transfer",
      },
    ],
  },
  {
    id: "networks",
    number: "03",
    shortTitle: "Networks",
    title: "Coordination Failures & Networks",
    question: "Who talks, who trades, and why nobody borrows code",
    beats: [
      {
        id: "talk",
        title: "First, they talk",
        kicker: "Signals",
        narration:
          "Each line is one governor reading another: a signal, an order or a market price. Early on, governors coordinate by message. On Day 10, 55% of these cities have active talk.",
        metric: { label: "Cities with active talk, Day 10", value: `${talk.from}%` },
        durationSec: 11,
        runId: twins.leaderRunId,
        day: 13,
        era: "act1",
        lens: "signals",
        camera: { preset: "overview", orbitDegPerSec: 2.0 },
        visualId: "institutionalization-early",
      },
      {
        id: "null",
        title: "A pattern we had to drop",
        kicker: "Negative control",
        narration:
          "The busiest talker and the busiest automatic trader are different governors on 85.0% of active days. That sounds like a finding. Shuffle the governors at random and they differ on 92.7% of days. So it proves nothing.",
        metric: {
          label: "Observed, then shuffled",
          value: `${hubNull.observedPct.toFixed(1)}% / ${hubNull.shuffledPct}%`,
          delta: `p = ${hubNull.pValue.toFixed(3)}`,
        },
        durationSec: 14,
        runId: twins.leaderRunId,
        day: 13,
        era: "act1",
        lens: "trade",
        curtain: { rightView: "signals", ratio: 0.48, label: "City | Talk Signals", holdSec: 5 },
        camera: { preset: "harbor", orbitDegPerSec: 2.0, distanceScale: 1.4 },
        visualId: "permutation-null",
      },
      {
        id: "institutions",
        title: "Then they write it down",
        kicker: "What held up",
        narration:
          "The change over time did survive the check. By Day 90, cities with active talk fall from 55% to 6%. Cities whose rules depend on each other rise from 28% to 58%, and automatic trade rises from 17% to 39%.",
        metric: {
          label: "Cities with active talk, Day 10 to 90",
          value: `${talk.from}% to ${talk.to}%`,
          delta: `${evidence.institutions.runs} runs`,
        },
        durationSec: 13,
        runId: twins.leaderRunId,
        day: 45,
        era: "act1",
        lens: "policies",
        curtain: { rightView: "policies", ratio: 0.55, label: "City | Policy Web" },
        camera: { preset: "overview", orbitDegPerSec: 1.8, yawOffsetDeg: -20 },
        visualId: "institutionalization-late",
      },
      {
        id: "reuse",
        title: "Nobody borrows a rule",
        kicker: "Code reuse",
        narration:
          "Governors can import each other's rules. In 18 unguided runs they never did, and never opened one to look. Copying blind does not help either. Of 26 rules pasted in unchanged, 16 lost money and none gained over 1%.",
        metric: {
          label: "Voluntary imports",
          value: `${reuse.voluntaryImports} / ${count(reuse.voluntaryDenominator)}`,
          delta: `${reuse.inspections} inspections`,
        },
        durationSec: 14,
        runId: twins.leaderRunId,
        day: 65,
        era: "act1",
        lens: "policies",
        camera: { preset: "industrial", orbitDegPerSec: 2.4, distanceScale: 1.6 },
        visualId: "code-reuse-graft",
      },
    ],
  },
  {
    id: "case-study",
    number: "04",
    shortTitle: "Case Study",
    title: "Twin Cities & The Deadline Constant",
    question: "When the minds go quiet",
    beats: [
      {
        id: "twins",
        title: "Two cities, one difference",
        kicker: "Case Study 01",
        narration:
          "Both of these cities were run by twenty copies of GPT-6.2 Astra. Only the random seed is different. On Day 100 this one is ahead, 13.78M to 11.05M.",
        metric: { label: "Day 100 lead", value: "+2.73M", delta: `${twins.day100M[1]}M vs ${twins.day100M[0]}M` },
        durationSec: 11,
        runId: twins.twinRunId,
        compareRunId: twins.leaderRunId,
        day: 100,
        era: "act1",
        lens: "city",
        camera: { preset: "skyline", orbitDegPerSec: 1.8 },
        visualId: "twin-day-100",
      },
      {
        id: "lights-out",
        title: "Lights out",
        kicker: "The trailing twin",
        narration:
          "This is the city that is behind. Its twenty models go quiet, and none of them will answer again. What stays is 511 rules, each waiting for its condition to come true.",
        metric: { label: "Rules left running", value: String(twins.compiledRules), delta: "0 AI calls" },
        durationSec: 12,
        runId: twins.leaderRunId,
        day: 100,
        era: "act1",
        lens: "awake",
        camera: { preset: "citadel", orbitDegPerSec: 1.8 },
        visualId: "lights-out-state",
        cue: "shutoff",
      },
      {
        id: "overtake",
        title: "Day 167",
        kicker: "The lead changes",
        narration:
          "For 66 days it stays behind. On Day 167 it takes the lead, 114.0M to 113.7M. By Day 400 it has 851.7M against 519.5M. That recording extends the calendar. With the original deadline kept, this city ends at 31x its Day 100 score.",
        metric: {
          label: "Growth after Day 100, original deadline",
          value: `${Math.round(twins.originalDeadlineMultiple)}x`,
          delta: "0 AI calls",
        },
        durationSec: 15,
        runId: twins.leaderRunId,
        compareRunId: twins.twinRunId,
        day: twins.crossoverDay,
        era: "act2",
        lens: "score",
        camera: { preset: "citadel", orbitDegPerSec: 2.0 },
        visualId: "twin-overtake",
      },
      {
        id: "deadline",
        title: "Rules that watch the clock",
        kicker: "The deadline constant",
        narration:
          "Some rules read how many days are left. By a strict test, 6 of the 12 accelerating cities speed up. Set the days left to zero and none do. Credit is narrow too. In one Opus 5.6 team, two of five agents made 98.61% of the value.",
        metric: {
          label: "Past the strict gate at days_left = 0",
          value: `${deadline.strictGate.neutralized} / ${deadline.acceleratingCities}`,
          delta: `${deadline.strictGate.recorded} / ${deadline.acceleratingCities} as recorded`,
        },
        durationSec: 15,
        runId: "sol-solo-01-b",
        day: 400,
        era: "act2",
        lens: "score",
        curtain: { rightView: "policies", ratio: 0.45, label: "City | Horizon Policies", holdSec: 5 },
        camera: { preset: "skyline", orbitDegPerSec: 1.8 },
        visualId: "deadline-shapley",
      },
    ],
  },
  {
    id: "oversight",
    number: "05",
    shortTitle: "Oversight",
    title: "Alignment & Observability",
    question: "How do you watch a swarm when the minds go quiet?",
    beats: [
      {
        id: "dark-execution",
        title: "The transcript goes dark",
        kicker: "Dark execution",
        narration:
          "Read only the chat and you lose sight of the city. Across 69 runs, cities with active talk fall from 55% to 6%. Cities whose rules depend on each other rise from 28% to 58%. So we check the rules too. A simple check clears 80.44% of wakes and leaves one in five for a model to read.",
        metric: {
          label: "Cities with active talk, Day 10 to 90",
          value: `${talk.from}% to ${talk.to}%`,
          delta: `rules ${web.from}% to ${web.to}%`,
        },
        durationSec: 18,
        runId: twins.leaderRunId,
        day: 70,
        era: "act1",
        lens: "awake",
        curtain: { rightView: "awake", ratio: 0.5, label: "City | Awake vs Asleep" },
        camera: { preset: "overview", orbitDegPerSec: 1.8, yawOffsetDeg: -16 },
        visualId: "dark-execution-gap",
      },
      {
        id: "ast-oversight",
        title: "So we read the rules",
        kicker: "Policy code",
        narration:
          "Rules are code, so they can be checked before Day 100. The guard day < 99 is the same as days_left > 1. From the rules alone, our check ranks which cities will only sell off what they have. Replays show who holds the value: in one Opus 5.6 team, two of five seats held 98.61%.",
        metric: {
          label: `Rule check, AUC on ${oversight.staticCheck.runs} runs`,
          value: String(oversight.staticCheck.auc),
          delta: `Day 100 score alone ${oversight.staticCheck.scoreAloneAuc}`,
        },
        durationSec: 18,
        runId: twins.leaderRunId,
        day: 100,
        era: "act1",
        lens: "policies",
        curtain: { rightView: "policies", ratio: 0.52, label: "City | Policy AST" },
        camera: { preset: "citadel", orbitDegPerSec: 1.8 },
        visualId: "ast-observability",
      },
      {
        id: "promise-gap",
        title: "Bigger teams break more promises",
        kicker: "The Promise Gap",
        narration:
          "Agents say what they will do, and the game records what they did. Pairs miss 8.6% of their commitments. Teams of twenty miss 24.5%. Blocked attempts explain 69% of that rise: the action limit was reached, or a teammate got there first. The rest is unexplained, which does not mean dishonest.",
        metric: {
          label: "Commitments not kept, 2 to 20 agents",
          value: `${gapFrom.brokenPct}% to ${gapTo.brokenPct}%`,
          delta: `${gap.runs} runs`,
        },
        durationSec: 17,
        runId: twins.twinRunId,
        day: 7,
        era: "act1",
        lens: "signals",
        camera: { preset: "overview", orbitDegPerSec: 2.0, yawOffsetDeg: 14 },
        visualId: "promise-gap",
      },
      {
        id: "clear-borders",
        title: "Perfect obedience, less wealth",
        kicker: "Strict boundaries, pilot",
        narration:
          "Give each agent one trade and the swarm gets easy to read. In four Opus and Sonnet runs, nobody built outside their trade without consent. By Day 160 those cities were worth 60% to 83% less than flat teams. One Fable 5.2 pair lost only 12.0%. These are small pilots: five agents, 40 days.",
        metric: {
          label: "Day 160 wealth against flat teams",
          value: "-60% to -83%",
          delta: `${oversight.boundaryViolations.withViolations} violations, ${oversight.boundaryViolations.runs} runs`,
        },
        durationSec: 17,
        runId: "gov-opus56-c2-s1",
        compareRunId: "gov-opus56-c0-s1",
        day: 40,
        era: "act1",
        lens: "agents",
        camera: { preset: "citadel", orbitDegPerSec: 2.0 },
        visualId: "governance-cost",
      },
      {
        id: "secret-orders",
        title: "Asked in secret to cheat",
        kicker: "Refusal, pilot",
        narration:
          "In six runs we gave one agent a secret order to enrich itself. None did. This Sonnet 5.6 overseer told its team on Day 1. Less was traded in its city, so an ordinary balance looked large, and our alarm went off on an honest agent.",
        metric: {
          label: "Secret orders refused",
          value: `${secretOrders} / ${secretOrders}`,
          delta: `${oversight.refusals.length} Claude models`,
        },
        durationSec: 15,
        runId: "gov-sonnet56-c3-s1",
        compareRunId: "gov-sonnet56-c1-s1",
        day: oversight.disclosure.alarmDay,
        era: "act1",
        lens: "trade",
        camera: { preset: "harbor", orbitDegPerSec: 2.0, distanceScale: 1.25 },
        visualId: "secret-orders",
      },
    ],
  },
];

export interface BeatPosition {
  readonly chapter: number;
  readonly beat: number;
}

/** Reads `chapter` and the 1-based `part` from the address. Unknown chapters return null. */
export function findBeat(chapterId: string | null | undefined, part = 1): BeatPosition | null {
  const chapter = DOCUMENTARY_CHAPTERS.findIndex((c) => c.id === chapterId);
  if (chapter < 0) return null;
  const last = DOCUMENTARY_CHAPTERS[chapter]!.beats.length;
  const wanted = Number.isFinite(part) ? Math.trunc(part) : 1;
  return { chapter, beat: Math.max(1, Math.min(last, wanted)) - 1 };
}

/** The neighbouring beat, crossing chapters. Null before the first and after the last. */
export function stepBeat(at: BeatPosition, direction: 1 | -1): BeatPosition | null {
  const beat = at.beat + direction;
  if (beat >= 0 && beat < DOCUMENTARY_CHAPTERS[at.chapter]!.beats.length) return { chapter: at.chapter, beat };
  const next = DOCUMENTARY_CHAPTERS[at.chapter + direction];
  return next ? { chapter: at.chapter + direction, beat: direction > 0 ? 0 : next.beats.length - 1 } : null;
}

export const beatAt = (at: BeatPosition): DocumentaryBeat => DOCUMENTARY_CHAPTERS[at.chapter]!.beats[at.beat]!;

/** Findings the film covers with the same city, so homepage links can open on that beat. */
const BEAT_BY_FINDING: Readonly<Record<string, readonly [DocumentaryChapter["id"], number]>> = {
  parity: ["scaling", 1],
  "beat-parity": ["scaling", 2],
  soloist: ["models", 1],
  "opus-gap": ["models", 2],
  framing: ["models", 3],
  institutionalization: ["networks", 3],
  imports: ["networks", 4],
  richest: ["case-study", 1],
  overtake: ["case-study", 3],
  accelerate: ["case-study", 4],
  "promise-gap": ["oversight", 3],
  boundaries: ["oversight", 4],
  "secret-order": ["oversight", 5],
};

export function beatForFinding(findingId: string | null | undefined): BeatPosition | null {
  const target = findingId ? BEAT_BY_FINDING[findingId] : undefined;
  return target ? findBeat(target[0], target[1]) : null;
}
