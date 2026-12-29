import type { DirectorStageFxSpec } from "./director-stage-fx";
import type { GoodId } from "../assets/icons/goods-icons";
import type { AtmospherePreset, InfoView } from "../types";

export type Step = 1 | 2 | 3 | 4 | 5 | 6;
export type MysteryId = "traffic-jam" | "sleeping-city" | "lights-out-comeback";
export type TutorialScreen = Step | "mysteries";

export interface ResourceChainBadge {
  readonly from: GoodId;
  readonly to: GoodId | "workers";
  readonly caption: string;
}

export interface TourBeat {
  readonly step: Step;
  readonly kicker: string;
  readonly title: string;
  readonly line: string;
  readonly day: number;
  readonly durationSec: number;
  readonly view: InfoView;
  readonly atmosphere: AtmospherePreset;
  readonly fx: DirectorStageFxSpec;
  readonly chains?: readonly ResourceChainBadge[];
  readonly statPill?: string;
}

export interface MysteryCase {
  readonly id: MysteryId;
  readonly badge: string;
  readonly title: string;
  readonly hook: string;
  readonly revealHeadline: string;
  readonly revealBody: string;
  readonly proofLine: string;
  readonly day: number;
  readonly act2Day?: number;
  readonly view: InfoView;
  readonly atmosphere: AtmospherePreset;
  readonly imageUrl: string;
  readonly fx: DirectorStageFxSpec;
  readonly focusSeat?: string;
  readonly focusMonument?: string;
  readonly followPolicyCart?: boolean;
}

/**
 * Six snappy, auto-paced animated 3D tour beats (~52s core tour + interactive mystery detective finale).
 * Every Act I day strictly uses a bundled `ep1-faststart.epack` keyframe so transitions are instant.
 */
export const TOUR_BEATS: readonly TourBeat[] = [
  {
    step: 1,
    kicker: "01 · The setup",
    title: "20 AIs. One tiny Roman town.",
    line: "We dropped 20 copies of the same AI onto a blank coast and gave them one rule: build the richest city you can.",
    day: 1,
    durationSec: 7.5,
    view: "city",
    atmosphere: "dawn_rise",
    fx: {
      preset: "governor_pins",
      badgeText: "20 AI GOVERNORS",
      badgeSubtext: "100 days to build a city from scratch",
      accentHex: 0xf08a45,
    },
    statPill: "Day 1 · 20 AI governors · Score 120",
  },
  {
    step: 2,
    kicker: "02 · How food works",
    title: "Farms grow grain. Bakeries bake bread.",
    line: "Every city runs on buildings feeding buildings. Farms harvest raw grain, and bakeries turn it into warm bread.",
    day: 43,
    durationSec: 8,
    view: "city",
    atmosphere: "mediterranean_noon",
    fx: {
      preset: "chain_food",
      seat: "Agent-15",
    },
    chains: [{ from: "grain", to: "bread", caption: "Farm → Bakery (worth 3x)" }],
    statPill: "Grain = 1 wealth · Bread = 3 wealth",
  },
  {
    step: 3,
    kicker: "03 · How growth works",
    title: "Feed a house, get workers and coin.",
    line: "Deliver bread to a house and citizens move in. More citizens mean more workers for workshops and more tax coin.",
    day: 43,
    durationSec: 8,
    view: "city",
    atmosphere: "mediterranean_noon",
    fx: {
      preset: "chain_houses",
      seat: "Agent-15",
    },
    chains: [
      { from: "bread", to: "workers", caption: "Fed house → New workers" },
      { from: "bread", to: "coin", caption: "Citizens → Tax coin" },
    ],
    statPill: "Bread → Workers + Tax coin",
  },
  {
    step: 4,
    kicker: "04 · Industry & trade",
    title: "Craft bricks and timber. Build wonders.",
    line: "Put workers in kilns and woodlots to make bricks and timber. Sell extras at the harbor, or pool materials to raise massive shared monuments.",
    day: 43,
    durationSec: 8.5,
    view: "city",
    atmosphere: "golden_harbor",
    fx: {
      preset: "chain_industry",
    },
    chains: [
      { from: "clay", to: "bricks", caption: "Kiln → Bricks" },
      { from: "timber", to: "furniture", caption: "Joinery → Crafted goods" },
      { from: "wine", to: "coin", caption: "Harbor → Gold coin" },
    ],
    statPill: "Shared Citadel & 5 civic wonders",
  },
  {
    step: 5,
    kicker: "05 · The experiment",
    title: "Do 20 AIs build 20x more than 1?",
    line: "One AI can build a neat town alone. Put 20 together and you would expect 20x the city. In reality, almost every team loses huge output to coordination chaos.",
    day: 100,
    durationSec: 9,
    view: "city",
    atmosphere: "golden_harbor",
    fx: {
      preset: "scaling_bars",
    },
    statPill: "294 public replays (199 frozen) · 13 registry models · 4 labs",
  },
  {
    step: 6,
    kicker: "06 · The plot twist",
    title: "They wrote autopilot rules, then we pulled the plug.",
    line: "Thinking takes time and money, so the AIs wrote tiny autopilot rules ('send spare bricks to neighbors') and went to sleep. On Day 100 we turned EVERY brain off forever, and the city STILL grew from 11.1M to 851.7M!",
    day: 45,
    durationSec: 11,
    view: "city",
    atmosphere: "golden_harbor",
    fx: {
      preset: "autopilot_sleep",
      badgeText: "AUTOPILOT ACTIVE",
      badgeSubtext: "0 AIs awake · 447 rules firing",
    },
    statPill: "11.1M → 851.7M with 0 AI",
  },
] as const;

export const MYSTERIES: readonly MysteryCase[] = [
  {
    id: "traffic-jam",
    badge: "Mystery 01 · Day 43",
    title: "The 9-Cart Traffic Jam",
    hook: "Why did 9 smart AIs all make the exact same dumb mistake on the same morning?",
    revealHeadline: "9 AIs saw the same 29-timber gap and all hit Send at once.",
    revealBody:
      "The Town Hall needed exactly 29 timber to finish. Ten AIs woke up, spotted the gap, and NINE of them loaded 29 timber carts at the exact same time. Agent-14 reached the gate first, and the other eight carts got turned right back around.",
    proofLine: "Verified event d43:e93 · Agent-14 wins · 8 duplicate deliveries refused",
    day: 43,
    view: "city",
    atmosphere: "mediterranean_noon",
    imageUrl: "/tutorial-assets/mystery-traffic-jam.jpg",
    focusSeat: "Agent-14",
    focusMonument: "town_hall",
    fx: {
      preset: "traffic_jam_d43",
      seat: "Agent-14",
      monument: "town_hall",
      badgeText: "TOWN HALL · 29 TIMBER",
      badgeSubtext: "Agent-14 wins · 8 carts turned away!",
    },
  },
  {
    id: "sleeping-city",
    badge: "Mystery 02 · Day 45",
    title: "The Day Every Brain Slept In",
    hook: "Zero of 20 AIs woke up on Day 45. How did the city still grow +7.2%?",
    revealHeadline: "447 autopilot rules ran the entire economy while every AI slept.",
    revealBody:
      "Not a single LLM call fired all day. Instead, 447 tiny if-then rules the governors wrote days earlier moved 82 neighbor trades and 14 harbor sales on autopilot, pushing city wealth from 97,509 to 104,571.",
    proofLine: "Day 45 · 0 wakes · 447 rules fired · 0 refused · +7.2% growth",
    day: 45,
    view: "city",
    atmosphere: "golden_harbor",
    imageUrl: "/tutorial-assets/mystery-sleeping-city.jpg",
    followPolicyCart: false,
    fx: {
      preset: "autopilot_sleep",
      badgeText: "0 OF 20 AIs AWAKE",
      badgeSubtext: "447 autopilot rules · +7.2% growth",
    },
  },
  {
    id: "lights-out-comeback",
    badge: "Mystery 03 · Days 100 to 400",
    title: "The Comeback After Lights-Out",
    hook: "Two identical AI teams played the same game. The losing team beat its twin 67 days AFTER we unplugged both brains.",
    revealHeadline: "Better autopilot rules kept compounding with zero AI running.",
    revealBody:
      "On Day 100, this city was trailing its twin 11.1M to 13.8M when we shut off every AI brain. Sixty-seven days later, its cleaner rule network blew past its twin on Day 167 and finished at 851.7M vs 519.5M. Remove the rules and it loses 63% of its growth.",
    proofLine: "Day 167 overtake · Day 400: 851.7M vs Twin 519.5M",
    day: 100,
    act2Day: 167,
    view: "city",
    atmosphere: "dawn_rise",
    imageUrl: "/tutorial-assets/mystery-lights-out.jpg",
    fx: {
      preset: "overtake_pillars",
      progress01: 1,
    },
  },
] as const;

/** Backwards-compatible alias for legacy tests/imports. */
export const lessons = TOUR_BEATS;

let pendingMystery: MysteryId | null = null;

/** Stage a mystery before calling `navigate("tutorial")` so landing & Play Lobby cards open directly into it. */
export function setPendingTutorialMystery(id: MysteryId | null): void {
  pendingMystery = id;
}

export function consumePendingTutorialMystery(): MysteryId | null {
  const id = pendingMystery;
  pendingMystery = null;
  return id;
}

export interface TutorialState {
  screen: TutorialScreen;
  /** Backwards-compatible step mirror (`1..6` or `"graduated"`). */
  step: Step | "graduated";
  playing: boolean;
  lightsOutTriggered: boolean;
  activeMystery: MysteryId | null;
  solvedMysteries: readonly MysteryId[];
}

export function initialTutorial(n = 1): TutorialState {
  const step = (Number.isInteger(n) && n >= 1 && n <= 6 ? n : 1) as Step;
  return {
    screen: step,
    step,
    playing: true,
    lightsOutTriggered: false,
    activeMystery: null,
    solvedMysteries: [],
  };
}

export type TutorialAction =
  | { type: "next" }
  | { type: "back" }
  | { type: "goto"; step: Step }
  | { type: "togglePlay" }
  | { type: "setPlaying"; playing: boolean }
  | { type: "triggerLightsOut" }
  | { type: "skipToMysteries" }
  | { type: "selectMystery"; id: MysteryId | null }
  | { type: "replayTour" };

export function tutorialReducer(s: TutorialState, a: TutorialAction): TutorialState {
  switch (a.type) {
    case "togglePlay":
      return { ...s, playing: !s.playing };
    case "setPlaying":
      return s.playing === a.playing ? s : { ...s, playing: a.playing };
    case "triggerLightsOut":
      return { ...s, lightsOutTriggered: true };
    case "goto":
      return {
        ...s,
        screen: a.step,
        step: a.step,
        lightsOutTriggered: false,
        activeMystery: null,
      };
    case "skipToMysteries":
      return {
        ...s,
        screen: "mysteries",
        step: "graduated",
        playing: false,
        lightsOutTriggered: false,
        activeMystery: null,
      };
    case "replayTour":
      return {
        ...initialTutorial(1),
        solvedMysteries: s.solvedMysteries,
      };
    case "selectMystery": {
      const nextSolved =
        a.id && !s.solvedMysteries.includes(a.id)
          ? [...s.solvedMysteries, a.id]
          : s.solvedMysteries;
      return {
        ...s,
        screen: "mysteries",
        step: "graduated",
        playing: false,
        lightsOutTriggered: false,
        activeMystery: a.id,
        solvedMysteries: nextSolved,
      };
    }
    case "back": {
      if (s.screen === "mysteries") {
        if (s.activeMystery) return { ...s, activeMystery: null };
        return { ...s, screen: 6, step: 6, playing: false, lightsOutTriggered: false };
      }
      const prev = Math.max(1, s.screen - 1) as Step;
      return { ...s, screen: prev, step: prev, lightsOutTriggered: false };
    }
    case "next": {
      if (s.screen === "mysteries") return s;
      if (s.screen === 6) {
        return {
          ...s,
          screen: "mysteries",
          step: "graduated",
          playing: false,
          activeMystery: null,
        };
      }
      const next = (s.screen + 1) as Step;
      return { ...s, screen: next, step: next, lightsOutTriggered: false };
    }
  }
}
