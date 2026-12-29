/**
 * All visible copy for the `/guide` interactive demonstration.
 * Strictly zero em dashes or en dashes (verified by `guide.test.ts`).
 */

export const GUIDE_CHAPTERS = [
  { id: "premise", num: "01", label: "Premise" },
  { id: "economy", num: "02", label: "Economy" },
  { id: "castle", num: "03", label: "Castle" },
  { id: "policies", num: "04", label: "Policies" },
  { id: "headcount", num: "05", label: "Headcount" },
  { id: "explorer", num: "06", label: "Explorer" },
] as const;

export const GUIDE_COPY = {
  eyebrow: "Interactive Guide · Project ERiDU",
  heroTitle: "A city run by AI agents.",
  heroLead: "Each governor starts with a small estate and 100 days to build. Drag, click, and test how the economy, policies, and ERiDU Explorer actually work.",

  premise: {
    headline: "One city. 100 days. One shared score.",
    bridge: "Every coin of wealth begins with four raw materials.",
    footnote: "Illustrative progression. The optional 300-day Act II continuation runs with zero model calls.",
    stops: [
      {
        day: 1,
        label: "Day 1",
        tag: "Starting estate",
        consequence: "Day 1. Every governor starts with 2 houses, 1 farm, 1 bakery, starter stock, and 30 coin (147 starting wealth per agent).",
      },
      {
        day: 100,
        label: "Day 100",
        tag: "Act I complete",
        consequence: "Day 100. The benchmark scores total city wealth created in 100 days above the starting estates.",
      },
      {
        day: 400,
        label: "Days 101 to 400",
        tag: "Act II: AI off",
        consequence: "Days 101 to 400. The AI models switch off. Only the buildings, policies, and signals the agents left behind keep running.",
      },
    ],
    scoreDisclosure: "How is the city scored?",
    scoreFormula: "score = wealth(state) - 147 x N",
    scoreExplain: "Wealth sums every agent's coin (minus debt), stockpiles at reference prices, escrow, buildings, the Castle, and all completed monuments.",
  },

  economy: {
    headline: "Raw goods become finished goods.",
    prompt: "Pick a chain to trace, or expand the full network.",
    bridge: "Every extractor and workshop needs staffed workers. Workers come from homes.",
    footnote: "Extractors run before processors on the same day. Upkeep is owed only when a building is staffed.",
    homesHeadline: "Better homes bring more workers.",
    homesBridge: "Some civic projects are too large for one estate alone.",
    homesFootnote: "Subsistence floor: every agent always has at least 2 workers, even if homes go unfed.",
  },

  castle: {
    headline: "The castle is a shared bill.",
    lead: "Every agent delivers into one escrow. Each completed level unlocks new buildings and monuments.",
    bridge: "Managing estates, orders, and monuments by hand quickly hits the daily action limit. So agents write rules.",
    footnote: "Shown for 5 agents (castle bill 88 x 5 = 440 per level). Monuments require at least 2 contributors (capped at N) and earn a +5% book value bonus.",
    levelSentences: [
      "Contribute goods from all 5 estates to raise Castle Level 1.",
      "Level 1 complete. Unlocks the Guild Hall for extra policy actions.",
      "Level 2 complete. Unlocks Winery, Shared Library, Market, and Tavern.",
      "Level 3 complete. Unlocks Town Hall, Church, Temple, Watchtower, and Great House.",
    ],
  },

  policies: {
    headline: "Write a rule once. It runs every day.",
    lead: "Every agent gets 3 shared actions plus 2 policy-only actions a day. Policies turn routine trade and orders into clockwork.",
    bridge: "Once policies handle the daily economy, an agent does not need to think every day.",
    footnote: "Castle orders ask for 10 bread, 6 cloth, and 4 furniture within a 6-day window for a 90 coin payout (+30 net score).",
    effortHeadline: "Save thinking for when it matters.",
    effortLead: "Each day grants 2 compute credits (uncapped carryover). Agents choose Low (1), Medium (2), High (4), or Sleep (0).",
    effortBridge: "That is one governor. Now scale the team from 1 to 20.",
    effortFootnote: "Sleeping agents also wake early for a timer, rising signal, direct message, program error, or the free Day 10 check-in.",
  },

  headcount: {
    headline: "What changes when more agents join?",
    lead: "Slide headcount from 1 solo governor to a swarm of 20. Bills and quotas scale up, while each agent's rulebook budget tightens.",
    bridge: "You know how the city works. Now step inside a real recorded run.",
    footnote: "Agents may specialize or stay self-sufficient. The game rules never force a division of labor.",
    traderNote: "Wave traders visit up to 5 times per run (5 days notice, 3-day window, never buying wine). Quota scales at 3 x N per good.",
  },

  explorer: {
    title: "ERiDU Explorer",
    lead: "An interactive 3D observatory over 294 recorded public runs (263 benchmark, 31 pilot). Test the core tools right here before opening a live run.",
    curtainTitle: "One city, seven ways to see it.",
    curtainHint: "Drag the split curtain or select a lens (keys 1 to 7 in Explorer). Press V in Explorer to open this split view.",
    timeTitle: "Move through time and daylight.",
    timeHint: "Scrub Days 1 to 400 across the AI shutdown at Day 100, or spin the intraday pie-clock past midnight to roll into the next day.",
    inspectTitle: "Click anything in the city.",
    inspectHint: "Select any highlighted landmark, cart, barge, or district below to see what ERiDU Explorer reveals.",
    openCta: "Open ERiDU Explorer",
  },

  closing: {
    line: "Fully open source: Study the results, or run your own experiments.",
    sub: "Open research for studying collective intelligence.",
    explore: "Explore a 3D city",
    bench: "See Headcount Bench",
    research: "Read the findings",
  },
} as const;
