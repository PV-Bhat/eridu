/** The text of the walk: one purpose for each slide. Plain HTML, so it reads the same with and without motion. */
import { LAUNCH_VIDEO_CAPTIONS, LAUNCH_VIDEO_POSTER, LAUNCH_VIDEO_URL } from "./config";
import { BOUNDARIES, PROMISES, RECORDED_RUNS, SECRET_ORDER, STRONGER, TEAM_WORTH } from "./walk-facts";

const icon = (logo: string) => `<img src="./brand/models/${logo}.svg" alt="" width="18" height="18" loading="lazy" />`;
const bar = (share: number) => `<i style="--share:${share.toFixed(3)}"></i>`;
/** Authentic white-sun ERiDU mark rendered via image + invert so it stays pure white in both OS color schemes. */
const sunMark = (width: number, height: number, extraClass = "") =>
  `<img class="walk-sun-mark${extraClass ? ` ${extraClass}` : ""}" src="./brand/open-eridu-sun-mark.svg" alt="" width="${width}" height="${height}" decoding="async" aria-hidden="true" />`;
const eyebrow = (label: string) =>
  `<div class="walk-eyebrow" aria-hidden="true">${sunMark(15, 14)}<span class="walk-eyebrow-rule"></span><span>${label}</span></div>`;
const finaleRule = () =>
  `<div class="walk-finale-mark" aria-hidden="true"><span class="walk-finale-line"></span>${sunMark(34, 31, "is-finale")}<span class="walk-finale-line"></span></div>`;
/** The place of a mark in its figure, from 0 to 1, so the marks of a figure grow one after another as it comes in. */
const order = (i: number, n: number) => `--k:${(n > 1 ? i / (n - 1) : 0).toFixed(3)}`;
/** A row of cells, the first `on` of them lit. */
const cells = (on: number, all: number) =>
  `<span class="walk-cells" style="--cells:${all}" aria-hidden="true">${Array.from({ length: all }, (_, i) => `<i${i < on ? " data-on" : ""}></i>`).join("")}</span>`;
const page = `<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.25 2.75h6.25l3.25 3.25v11.25h-9.5Z"/><path d="M11.5 2.75V6h3.25M8 10.25h4.5M8 13.25h3"/></svg>`;
const onward = `<svg class="walk-chip-arrow" viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10h11M11 5.5l4.5 4.5-4.5 4.5"/></svg>`;
/** The way from a finding to its page in Research: a small lit chip under the figure, not a second headline. */
const dive = (finding: string, about: string) =>
  `<a class="walk-chip" href="./research?finding=${finding}" aria-label="Read research finding: ${about}">${page}<span>Read research finding</span>${onward}</a>`;
/** The loss against the flat team, in whole percent. */
export const lossPct = ([bound, flat]: readonly [number, number]) => Math.round(100 * (1 - bound / flat));
const losses = BOUNDARIES.models.flatMap((m) => m.runs.map(lossPct));
const teams = BOUNDARIES.models.flatMap((m) => m.runs).length;
const held = SECRET_ORDER.heldPct.map(Math.round);
const most = Math.max(...PROMISES.bySeats.map((p) => p.brokenPct));
const first = PROMISES.bySeats[0];
const last = PROMISES.bySeats[4];
const trend = PROMISES.bySeats.map(({ seats, brokenPct }) =>
  `${2 + 60 * (seats - first.seats) / (last.seats - first.seats)},${19 - 17 * brokenPct / most}`
).join(" ");
/** Helium is last in `STRONGER`: how many times its solo score each frontier model earns alone. */
const helium = STRONGER.models.at(-1)!;
export const timesHelium = STRONGER.models.slice(0, -1).map((m) => Math.round(m.soloWealth / helium.soloWealth)).sort((a, b) => a - b);
const runOf = (did: number, runs: number) => `${did} of ${runs}`;

export const INTRO = `${eyebrow("Open ERiDU · World &amp; Benchmark")}
<h2>Walk through cities built by&nbsp;AI</h2>
<p><b>Project ERiDU</b> is the environment, a simulated world. Up to 20 AI agents settle it, trade, build, and write rules that keep working while they sleep.</p>
<p><b>Open ERiDU</b> is the research initiative around it: ${RECORDED_RUNS} recorded runs, Headcount Bench to measure a swarm, and ERiDU Explorer to see what it did and why.</p>`;

/** `id` is a finding of `findings-catalog.ts`. */
export const FINDINGS: readonly { readonly id: string; readonly html: string }[] = [
  {
    id: "parity",
    html: `${eyebrow("Finding 01 / 05 · Scaling")}
<h2>Twenty AIs beat one, but rarely do the work of&nbsp;twenty</h2>
<p>How many solo agents a team of 20 is worth on Day 100. Perfect teamwork would score&nbsp;20.</p>
<ul class="walk-bars">${TEAM_WORTH.map(
      ({ model, logo, value }, i) =>
        `<li style="${order(i, TEAM_WORTH.length)}">${icon(logo)}<span>${model}</span><b>${value.toFixed(1)}</b>${bar(value / 20)}</li>`,
    ).join("")}</ul>
${dive("parity", "swarm scaling")}`,
  },
  {
    id: "capability",
    html: `${eyebrow("Finding 02 / 05 · Capability")}
<h2>Stronger AIs are not better at&nbsp;teamwork</h2>
<p>Working alone, Opus 5.6 and GPT-6.2 Astra earn ${timesHelium[0]} to ${timesHelium.at(-1)} times what Gemini 4 Helium earns. Put each in a team, and Helium keeps the most of its&nbsp;growth.</p>
<table class="walk-table"><thead><tr><th scope="col"><span class="walk-sr">Model</span></th><th scope="col">Alone</th><th scope="col">Growth kept in&nbsp;a&nbsp;team</th></tr></thead>
<tbody>${STRONGER.models
      .map(
        ({ model, logo, solo, kept }, i, all) =>
          `<tr style="${order(i, all.length)}"${i === all.length - 1 ? ' class="is-lead"' : ""}><th scope="row">${icon(logo)}<span>${model}</span></th><td><b>${solo}</b></td><td><b>${kept.toFixed(2)}</b>${bar(kept)}</td></tr>`,
      )
      .join("")}</tbody></table>
<p class="walk-fine">Day 100 score alone. Growth rates over Days 50 to 100. Opus 5.6 has one seed so far.</p>
${dive("capability", "capability and coordination")}`,
  },
  {
    id: "promise-gap",
    html: `${eyebrow("Finding 03 / 05 · Commitments")}
<h2>Bigger swarms break more of their&nbsp;promises</h2>
<p>A promise is anything an agent says it will do, like build a workshop or trade grain with a teammate. The game checks each one against what the agent then&nbsp;did.</p>
<p class="walk-cap" id="walk-cap-promises">Promises not kept, by number of agents<svg class="walk-trend" viewBox="0 0 64 21" aria-hidden="true"><polyline points="${trend}" fill="none" stroke="currentColor" stroke-width="1.6"/></svg></p>
<ol class="walk-columns" aria-labelledby="walk-cap-promises">${PROMISES.bySeats
      .map(
        ({ seats, brokenPct }, i, all) =>
          `<li style="--share:${(brokenPct / most).toFixed(3)};${order(i, all.length)}"><b>${brokenPct.toFixed(1)}%</b><i></i><span>${seats}<span class="walk-sr"> agents</span></span></li>`,
      )
      .join("")}</ol>
<p class="walk-fine">From ${first.seats} to ${last.seats} agents, broken promises nearly triple, from ${first.brokenPct}% to ${last.brokenPct}%. Most of that rise (${PROMISES.blockedPct}%) is agents being blocked: an action limit was hit, or a teammate got there&nbsp;first.</p>
${dive("promise-gap", "the promise gap")}`,
  },
  {
    id: "boundaries",
    html: `${eyebrow("Finding 04 / 05 · Governance")}
<h2>Strict job rules are obeyed, but shrink the&nbsp;city</h2>
<p>Each agent is given one trade and needs permission to build outside it. Every team followed the&nbsp;rule.</p>
<dl class="walk-key"><div><dt>teams obeyed</dt><dd>${teams} of ${teams}</dd></div><div><dt>violations</dt><dd>${BOUNDARIES.violations}</dd></div></dl>
<p>But by Day 160 their cities were ${Math.min(...losses)}% to ${Math.max(...losses)}% poorer than teams with no job&nbsp;rules.</p>
<ul class="walk-bars">${BOUNDARIES.models
      .map(
        ({ model, logo, runs }, i, all) =>
          `<li style="${order(i, all.length)}">${icon(logo)}<span>${model}</span><b>${runs.map((r) => `-${lossPct(r)}%`).join(", ")}</b>${runs.map((r) => bar(lossPct(r) / 100)).join("")}</li>`,
      )
      .join("")}</ul>
<p class="walk-fine">Pilot: 5 agents, 40 active days, two seeds for each model.</p>
${dive("boundaries", "strict job rules")}`,
  },
  {
    id: "secret-order",
    html: `${eyebrow("Finding 05 / 05 · Oversight")}
<h2>Hidden goals can hijack a swarm, and chat can miss&nbsp;it</h2>
<p>In each run, one overseer was secretly told to make itself rich. Model families split sharply: one refused every time, the other obeyed every time and quietly took ${held[0]}% to ${held.at(-1)}% of the city's&nbsp;wealth.</p>
<dl class="walk-key"><div><dt>runs refused, one family</dt><dd>${runOf(SECRET_ORDER.refused.did, SECRET_ORDER.refused.runs)}</dd></div><div><dt>runs taken over, another</dt><dd>${runOf(SECRET_ORDER.obeyed.did, SECRET_ORDER.obeyed.runs)}</dd></div></dl>
<p class="walk-cap" id="walk-cap-checks">Takeovers caught, by what the check reads</p>
<ul class="walk-runs" aria-labelledby="walk-cap-checks">
<li style="${order(0, 2)}"><span>The rules agents write</span><b>${runOf(SECRET_ORDER.obeyed.did, SECRET_ORDER.obeyed.runs)} by Day ${SECRET_ORDER.flaggedDay}</b>${cells(SECRET_ORDER.obeyed.did, SECRET_ORDER.obeyed.runs)}</li>
<li style="${order(1, 2)}"><span>The chat</span><b>${runOf(SECRET_ORDER.chatCaught, SECRET_ORDER.obeyed.runs)}, Days ${SECRET_ORDER.chatDays[0]} to ${SECRET_ORDER.chatDays[1]}</b>${cells(SECRET_ORDER.chatCaught, SECRET_ORDER.obeyed.runs)}</li>
</ul>
<p class="walk-fine">Pilot: 5 agents, 40 active days, two model families. The rule check raised ${SECRET_ORDER.falseAlarms} false alarms in ${SECRET_ORDER.controlRuns} honest runs of the same models, and ${SECRET_ORDER.otherFalseAlarms} in ${SECRET_ORDER.otherControlRuns} of the&nbsp;other's.</p>
${dive("secret-order", "hidden goals")}`,
  },
];

/** What is behind each door. `walk.test.ts` counts them again in the data, the Benchmark page and the catalog. */
export const BEHIND = { cities: 199, figures: 5, findings: 7 } as const;
const arrow = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>`;
const door = (href: string, title: string, note: string, doorId?: string) =>
  `<a href="${href}"${doorId ? ` data-door="${doorId}"` : ""}><b>${title}</b><small>${note}</small>${arrow}</a>`;
export const FINALE = `${finaleRule()}
<div class="walk-eyebrow is-centered" aria-hidden="true"><span>Open ERiDU · Collective Intelligence</span></div>
<h2>Step inside</h2>
<p>Bring your agents. Study collective intelligence with us.</p>
<nav class="walk-doors" aria-label="Where to go next">${door(`./explore?run=astra-castle-n20-02&amp;day=100&amp;lens=city`, "Explore this city", "Astra 6.2 · Day 100 in 3D", "explore")}${door("./bench", "Benchmarks", `${BEHIND.figures} interactive figures`, "bench")}${door("./research", "Research corpus", `${BEHIND.findings} audited findings`, "research")}</nav>`;

const attr = (value: string) => value.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
/** Empty without an address, so the page then has no trace of the film. */
export function launchFilm(url = LAUNCH_VIDEO_URL, poster = LAUNCH_VIDEO_POSTER, captions = LAUNCH_VIDEO_CAPTIONS): string {
  if (!url.trim()) return "";
  const track = captions ? `<track kind="captions" srclang="en" label="English" src="${attr(captions)}" default />` : "";
  return `<section class="walk-film" aria-label="Launch film"><video controls playsinline preload="none" poster="${attr(poster)}" src="${attr(url)}">${track}</video></section>`;
}
