/**
 * The home page below its first line. The live harbor of `waterfront.ts` stays behind the whole page, and night falls
 * on it as the visitor scrolls. From the first slide on, the text has the left column and a live 3D city the right one
 * (`home-stage-boot.ts`): at each finding its camera flies to the shot of that finding (`home-shots.ts`), and turns a
 * little more with every bit of scroll inside the slide.
 *
 * On a wide screen each slide is staged like a keynote. It pins, its title scrolls in alone and stops, then the words
 * come in under it, the figure grows, and the chip to Research lights up (`STAGES` in `walk-path.ts`). Between the last
 * finding and the last screen, the frame opens with the scroll from the right column into a wide theater over the three
 * ways in.
 *
 * The text is plain page content and reads the same without the city. Reduced motion keeps everything but the movement:
 * every slide shows whole, the water stands still and the frame changes shape without a transition.
 */
import { sunriseVeil } from "../shell/sunrise-veil";
import type { HomeStageHandle, HomeStageShot } from "./home-stage-contract";
import { FINALE, FINDINGS, INTRO, launchFilm } from "./slides";
import { mountWaterfront } from "./waterfront";
import { CITY } from "./walk-facts";
import { LEAD, cubic, nightAt, progressIn, shortCaption, stagesAt, through, type SlideId, type Stage } from "./walk-path";

const EXPAND = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/></svg>`;
/** The dusk of each theme at the top of the page. */
const DUSK = { light: 0, dark: 0.22 } as const;
/** The CSS property of each stage of a slide. */
const STAGE_VARS: readonly (readonly [Stage, string])[] = [["title", "--p-title"], ["body", "--p-body"], ["viz", "--p-viz"], ["chip", "--p-chip"]];

function element(tag: string, className: string, html: string, attrs: Record<string, string> = {}): HTMLElement {
  const el = document.createElement(tag);
  el.className = className;
  el.innerHTML = html;
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  return el;
}

export function mountWalk(): void {
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  let stop = build(calm.matches);
  calm.addEventListener("change", () => {
    stop();
    stop = build(calm.matches);
  });
}

function build(reducedMotion: boolean): () => void {
  const root = document.documentElement;
  const home = document.querySelector<HTMLElement>(".home")!;
  const harbor = document.querySelector<HTMLElement>(".waterfront");
  const saveData = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData === true;
  /** The staged slides need the side column of a wide screen. */
  const wide = matchMedia("(min-width: 960px)");
  const off = new AbortController();
  const { signal } = off;

  const section = (slide: SlideId, id: string, html: string) =>
    slide === "finale"
      ? `<section class="beat is-finale" id="${id}" data-slide="finale"><div class="walk-finale-stage" aria-hidden="true"></div><div class="beat-text">${html}</div></section>`
      : `<section class="beat is-${slide === "intro" ? "intro" : "finding"}" id="${id}" data-slide="${slide}"><div class="beat-pin"><div class="beat-text">${html}</div></div></section>`;
  const fallbackHref = `./explore?run=${CITY.runId}&day=${CITY.day}&lens=city`;
  const firstCaption = `${CITY.model} · 20 agents · Day ${CITY.day}`;
  const walk = element(
    "div",
    "walk",
    `${launchFilm()}<div class="walk-rail"><div class="walk-scrim" aria-hidden="true"><div></div></div>` +
      `<div class="walk-track"><div class="home-live-dock"><figure class="home-live-frame" data-state="idle">` +
      `<div class="home-live-stage"></div>` +
      sunriseVeil("Opening the live city", "home-live-veil") +
      `<figcaption class="home-live-caption"><span class="cap-full">${firstCaption}</span><span class="cap-short" aria-hidden="true">${shortCaption(firstCaption)}</span></figcaption>` +
      `<p class="home-live-note" role="status"></p>` +
      `<a class="home-dive-pill" href="${fallbackHref}" aria-label="Dive in: open this city in Explore"><span>Dive in</span>${EXPAND}</a>` +
      `</figure></div></div>` +
      section("intro", "walk-intro", INTRO) +
      FINDINGS.map(({ id, html }) => section(id as SlideId, `finding-${id}`, html)).join("") +
      section("finale", "step-inside", FINALE) +
      `</div>`,
    { id: "walk" },
  );
  walk.classList.toggle("is-staged", !reducedMotion);
  const down = element(
    "a",
    "home-down",
    `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5.5 9 6.5 6.5L18.5 9"/></svg>`,
    { href: "#walk-intro", "aria-label": "Walk into the city" },
  );
  home.append(down);
  home.after(walk);

  const water = harbor ? mountWaterfront(harbor, reducedMotion || saveData) : null;
  const rail = walk.querySelector<HTMLElement>(".walk-rail")!;
  const beats = [...walk.querySelectorAll<HTMLElement>(".beat")];
  const frameEl = walk.querySelector<HTMLElement>(".home-live-frame")!;
  const host = frameEl.querySelector<HTMLElement>(".home-live-stage")!;
  const captionFull = frameEl.querySelector<HTMLElement>(".cap-full")!;
  const captionShort = frameEl.querySelector<HTMLElement>(".cap-short")!;
  const note = frameEl.querySelector<HTMLElement>(".home-live-note")!;
  const pill = frameEl.querySelector<HTMLAnchorElement>(".home-dive-pill")!;

  let stage: HomeStageHandle | null = null;
  let shots: Readonly<Record<string, HomeStageShot>> | null = null;
  let current: SlideId = "intro";
  let shown = "";
  let night = 0;
  let visible = false;

  function label(shot: HomeStageShot): void {
    captionFull.textContent = shot.caption;
    captionShort.textContent = shortCaption(shot.caption);
    pill.href = shot.exploreHref;
  }
  function present(): void {
    const shot = shots && (shots[current] ?? shots.intro);
    if (!shot) return;
    label(shot);
    if (stage && shown !== shot.id) {
      stage.show(shot);
      shown = shot.id;
    }
  }
  function fail(message: string): void {
    console.warn("The live city did not start", message);
    frameEl.dataset.state = "error";
    note.textContent = "The live city could not start in this browser. Dive in to open it in Explore.";
  }

  /** Loads the 3D stage once. It costs a few megabytes, so it waits for the hero to be done or for the first scroll. */
  let asked = false;
  function start(): void {
    if (asked || signal.aborted) return;
    asked = true;
    frameEl.dataset.state = "loading";
    Promise.all([import("./home-stage-boot"), import("./home-shots")])
      .then(([{ mountHomeStage }, { HOME_SHOTS }]) => {
        if (signal.aborted) return;
        shots = HOME_SHOTS;
        const first = HOME_SHOTS[current] ?? HOME_SHOTS.intro!;
        label(first);
        shown = first.id;
        stage = mountHomeStage(host, first, {
          onReady: () => {
            frameEl.dataset.state = "live";
          },
          onError: fail,
        });
        stage.setNight(night);
        stage.setPaused(!visible);
        water?.setBusy(visible);
        present();
        wake();
      })
      .catch((error) => fail(String(error)));
  }
  const soon = () => {
    if ("requestIdleCallback" in window) requestIdleCallback(start, { timeout: 2500 });
    else setTimeout(start, 1200);
  };
  if (!saveData) {
    if (document.readyState === "complete") soon();
    else addEventListener("load", soon, { once: true, signal });
    addEventListener("scroll", start, { once: true, passive: true, signal });
  }
  const near = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) start();
  }, { rootMargin: "60% 0px" });
  near.observe(frameEl);
  const seen = new IntersectionObserver((entries) => {
    visible = entries.some((e) => e.isIntersecting);
    stage?.setPaused(!visible);
    water?.setBusy(visible && stage !== null);
  });
  seen.observe(frameEl);
  const sized = new ResizeObserver(() => stage?.resize());
  sized.observe(host);

  /**
   * Where each slide runs on the page, in scroll pixels. A slide starts `LEAD` screens before its top reaches the top of
   * the screen and ends when it unpins. `stops` turns scroll into steps of the walk for the night: 0 at the top, then 1
   * to 7 as each slide stands in the middle of the screen. The frame opens over the last screen from `open[0]` to
   * `open[1]`, while the last slide comes up from the bottom of the screen to its top.
   */
  type Span = { readonly el: HTMLElement; readonly id: SlideId; readonly start: number; readonly end: number; staged: boolean; vars: string };
  let spans: Span[] = [];
  let stops: [number, number][] = [[0, 0]];
  let open: [number, number] = [Infinity, Infinity];
  function measure(): void {
    const view = innerHeight;
    stops = [[0, 0]];
    spans = beats.map((el, i) => {
      const { top, bottom } = el.getBoundingClientRect();
      const at = top + scrollY;
      stops.push([Math.max(stops.at(-1)![0] + 1, (top + bottom) / 2 + scrollY - view / 2), i + 1]);
      // A slide taller than the screen cannot pin whole, so it scrolls as a page and shows at once.
      const text = el.querySelector<HTMLElement>(".beat-text")!;
      const tall = el.dataset.slide !== "finale" && text.offsetHeight > view - 120;
      el.toggleAttribute("data-tall", tall);
      const id = el.dataset.slide as SlideId;
      const staged = !reducedMotion && wide.matches && !tall && id !== "finale";
      const prior = spans[i];
      return { el, id, start: at - LEAD * view, end: at + (bottom - top) - view, staged, vars: prior?.el === el ? prior.vars : "" };
    });
    const finale = spans.at(-1)!;
    open = [finale.start + LEAD * view - view, finale.start + LEAD * view];
    wake();
  }

  let frame = 0;
  let last = 0;
  let y = -1;
  let opened = -1;
  function draw(now: number): void {
    const elapsed = last ? Math.min(64, now - last) : 16;
    last = now;
    // The walk follows the scroll with a short delay, so a mouse wheel glides instead of jumping.
    const lag = reducedMotion ? 1 : 1 - Math.exp(-elapsed / 110);
    const target = scrollY;
    y = y < 0 ? target : y + (target - y) * lag;
    if (Math.abs(target - y) < 0.5) y = target;

    night = nightAt(through(stops, y), root.dataset.theme === "dark" ? DUSK.dark : DUSK.light);
    water?.setNight(night);
    stage?.setNight(night);
    // On the hero the big mark is the logo, so the small one in the header waits for the first scroll.
    root.toggleAttribute("data-scrolled", target > 24);

    // Each slide stages its own title, words, figure and chip from its own progress.
    let active = spans[0];
    let activeP = 0;
    for (const span of spans) {
      const p = progressIn(y, span.start, span.end);
      if (span.start <= y) {
        active = span;
        activeP = p;
      }
      if (span.id === "finale") continue;
      const s = span.staged ? stagesAt(p) : null;
      const values = STAGE_VARS.map(([key]) => (s ? s[key].toFixed(4) : "1"));
      const vars = values.join(";");
      if (vars !== span.vars) {
        span.vars = vars;
        STAGE_VARS.forEach(([, name], i) => span.el.style.setProperty(name, values[i]!));
      }
    }

    // The frame opens with the scroll from the right column into the theater over the doors.
    const t = progressIn(y, open[0], open[1]);
    const ft = reducedMotion ? (t >= 0.5 ? 1 : 0) : cubic(t);
    if (ft !== opened) {
      opened = ft;
      rail.style.setProperty("--ft", ft.toFixed(4));
      walk.classList.toggle("is-wide", ft >= 0.999);
    }

    if (active) {
      if (active.id !== current) {
        current = active.id;
        present();
      }
      stage?.setScrollProgress?.(active.id, active.id === "finale" ? ft : activeP);
    }
    frame = y !== target ? requestAnimationFrame(draw) : 0;
    if (!frame) last = 0;
  }
  function wake(): void {
    if (!frame && !signal.aborted) frame = requestAnimationFrame(draw);
  }

  addEventListener("scroll", wake, { passive: true, signal });
  wide.addEventListener("change", measure, { signal });
  const resized = new ResizeObserver(measure);
  resized.observe(walk);
  const theme = new MutationObserver(wake);
  theme.observe(root, { attributeFilter: ["data-theme"] });

  return () => {
    off.abort();
    cancelAnimationFrame(frame);
    near.disconnect();
    seen.disconnect();
    sized.disconnect();
    resized.disconnect();
    theme.disconnect();
    stage?.dispose();
    water?.stop();
    for (const part of [walk, down]) part.remove();
    root.removeAttribute("data-scrolled");
  };
}
