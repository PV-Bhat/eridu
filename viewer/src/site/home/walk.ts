/**
 * The home page below its first line. The live harbor of `waterfront.ts` stays behind the whole page, and night falls
 * on it as the visitor scrolls. From the first slide on, the text has the left column and a live 3D city the right one
 * (`home-stage-boot.ts`): its camera makes one move through the whole walk, driven by the scroll (`home-shots.ts`), and
 * at each finding the city on the screen melts into the city of that finding.
 *
 * The first slide opens on the live showcase city, then a curtain sweeps across the frame with the scroll and leaves the
 * lens of the swarm underneath (`curtainAt` in `walk-path.ts`) before the findings begin.
 *
 * On a wide screen each slide is staged like a keynote. It pins, its title scrolls in alone and stops, then the words
 * come in under it, the figure grows, and the chip to Research lights up (`STAGES` in `walk-path.ts`). As it leaves it
 * fades just ahead of the next title (`staysAt`), while the city changes beside it. Between the last
 * finding and the last screen, the frame opens with the scroll from the right column into a wide theater over the three
 * ways in.
 *
 * The text is plain page content and reads the same without the city. Reduced motion keeps everything but the movement:
 * every slide shows whole, the water stands still and the frame changes shape without a transition.
 */
import "./walk.css";
import { constellation } from "./constellation";
import { sunriseVeil } from "../shell/sunrise-veil";
import type { HomeStageHandle, HomeStageShot } from "./home-stage-contract";
import { FINALE, FINDINGS, INTRO, launchFilm } from "./slides";
import { mountWaterfront } from "./waterfront";
import { INTRO_SHOT } from "./walk-facts";
import { LEAD, cubic, curtainAt, ease, nightAt, progressIn, shortCaption, springTo, stagesAt, staysAt, through, type SlideId, type Stage } from "./walk-path";

const EXPAND = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/></svg>`;
/** The dusk of each theme at the top of the page. */
const DUSK = { light: 0, dark: 0.22 } as const;
/** Milliseconds for the walk to catch up with the scroll: enough to round off a wheel tick, too short to feel. */
const SCROLL_LAG = 70;
/** While the page is this many screens ahead of the walk, a slide only passes by, so its city is not built. */
const RUSHING = 0.4;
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
  // The caption and the link of the first shot, until `home-shots.ts` arrives with the rest (`walk.test.ts` keeps them equal).
  const fallbackHref = INTRO_SHOT.exploreHref;
  const firstCaption = INTRO_SHOT.caption;
  const walk = element(
    "div",
    "walk",
    `${launchFilm()}<div class="walk-rail"><div class="walk-scrim" aria-hidden="true"><div></div></div>` +
      `<div class="walk-track"><div class="home-live-dock"><figure class="home-live-frame" data-state="idle">` +
      `<div class="home-live-stage"></div>` +
      `<div class="home-live-poster" aria-hidden="true"></div>` +
      sunriseVeil("Opening the live city", "home-live-veil") +
      `<figcaption class="home-live-caption"><img class="walk-sun-mark is-caption" src="./brand/open-eridu-sun-mark.svg" alt="" width="13" height="12" decoding="async" aria-hidden="true" /><span class="cap-text">${firstCaption}</span></figcaption>` +
      `<p class="home-live-note" role="status"></p>` +
      `<a class="home-dive-pill" href="${fallbackHref}" aria-label="Explore this city in ERiDU Explorer"><span>Explore this city</span>${EXPAND}</a>` +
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
  const dock = frameEl.parentElement!;
  const finaleSpace = walk.querySelector<HTMLElement>(".walk-finale-stage")!;
  const swarm = reducedMotion || saveData || walk.querySelector(".walk-film") ? null : constellation(home, frameEl);
  const host = frameEl.querySelector<HTMLElement>(".home-live-stage")!;
  const captionText = frameEl.querySelector<HTMLElement>(".cap-text")!;
  const note = frameEl.querySelector<HTMLElement>(".home-live-note")!;
  const pill = frameEl.querySelector<HTMLAnchorElement>(".home-dive-pill")!;
  const finaleDoor = walk.querySelector<HTMLAnchorElement>('[data-door="explore"]');
  const narrow = matchMedia("(max-width: 959px)");

  let stage: HomeStageHandle | null = null;
  let shots: Readonly<Record<string, HomeStageShot>> | null = null;
  let presentedShot: HomeStageShot | null = null;
  let currentCaption: string = firstCaption;
  let current: SlideId = "intro";
  let shown = "";
  let night = 0;
  let visible = false;

  const syncCaptionNode = () => {
    captionText.textContent = narrow.matches ? shortCaption(currentCaption) : currentCaption;
  };
  narrow.addEventListener("change", syncCaptionNode, { signal });
  syncCaptionNode();

  /** Build a destination URL that preserves theme and sky state alongside the shot's exact run, day, and lens. */
  function handoffHref(baseHref: string): string {
    try {
      const url = new URL(baseHref, location.href);
      const theme = root.dataset.theme === "dark" ? "dark" : "light";
      url.searchParams.set("theme", theme);
      url.searchParams.set("sky", theme === "dark" ? "synthwave_dawn" : "golden_harbor");
      if (night >= 0.65) url.searchParams.set("night", night.toFixed(2));
      return `${url.pathname}${url.search}${url.hash}`;
    } catch {
      return baseHref;
    }
  }
  function saveHandoff(targetShot: HomeStageShot | null): void {
    if (!targetShot) return;
    try {
      sessionStorage.setItem("eridu.homeHandoff", JSON.stringify({
        runId: targetShot.runId,
        sourceId: targetShot.sourceId ?? null,
        day: targetShot.day,
        lens: targetShot.lens === "comms" ? "signals" : targetShot.lens,
        theme: root.dataset.theme === "dark" ? "dark" : "light",
        sky: root.dataset.theme === "dark" ? "synthwave_dawn" : "golden_harbor",
        night,
        ts: Date.now(),
      }));
    } catch {
      // Storage may be blocked. Query params carry the handoff state.
    }
  }
  function label(shot: HomeStageShot): void {
    currentCaption = shot.caption;
    syncCaptionNode();
    const href = handoffHref(shot.exploreHref);
    pill.href = href;
    if (finaleDoor && shot.id === "finale") {
      finaleDoor.href = href;
      const small = finaleDoor.querySelector("small");
      if (small) small.textContent = shortCaption(shot.caption);
    }
  }
  function present(): void {
    const shot = shots && (shots[current] ?? shots.intro);
    if (!shot) return;
    if (!stage) label(shot);
    else if (shown !== shot.id) {
      stage.show(shot);
      shown = shot.id;
    }
  }
  /** The last successfully presented shot is the sole authority for caption, link, and handoff state. */
  function presented(id: string): void {
    const shot = shots?.[id];
    if (!shot) return;
    presentedShot = shot;
    label(shot);
    if (reducedMotion) return;
    captionText.animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: 240, easing: "ease-out" });
  }
  function fail(message: string): void {
    console.warn("The live city did not start", message);
    frameEl.dataset.state = "error";
    note.textContent = "The live city could not start in this browser. Explore this city to open it in ERiDU Explorer.";
  }

  for (const link of [pill, finaleDoor]) {
    if (!link) continue;
    link.addEventListener("click", (ev) => {
      if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.button !== 0) return;
      const auth = link === finaleDoor ? (presentedShot?.id === "finale" ? presentedShot : (shots?.finale ?? presentedShot)) : presentedShot;
      if (auth) {
        link.href = handoffHref(auth.exploreHref);
        saveHandoff(auth);
      }
    }, { signal });
  }

  /**
   * The code of the 3D stage downloads only once the visitor signals intent to leave the hero (scroll, wheel, touch,
   * key, hovering the down arrow, or scrolling close to the frame). Nothing downloads during the idle hero window.
   */
  type StageCode = [typeof import("./home-stage-boot"), typeof import("./home-shots")];
  let code: Promise<StageCode> | null = null;
  function prefetch(): Promise<StageCode> {
    if (code) return code;
    const next = Promise.all([import("./home-stage-boot"), import("./home-shots")]);
    code = next;
    // A failed download is asked for again next time.
    next.catch(() => {
      if (code === next) code = null;
    });
    return next;
  }
  let asked = false;
  function start(): void {
    if (asked || signal.aborted) return;
    asked = true;
    frameEl.dataset.state = "loading";
    prefetch()
      .then(([{ mountHomeStage }, { HOME_SHOTS }]) => {
        if (signal.aborted) return;
        shots = HOME_SHOTS;
        const first = HOME_SHOTS[current] ?? HOME_SHOTS.intro!;
        if (finaleDoor && HOME_SHOTS.finale) {
          finaleDoor.href = handoffHref(HOME_SHOTS.finale.exploreHref);
        }
        shown = first.id;
        stage = mountHomeStage(host, first, {
          onReady: () => {
            frameEl.dataset.state = "live";
            if (!presentedShot) presented(first.id);
          },
          onShotPresented: presented,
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
  if (!saveData) {
    for (const type of ["scroll", "wheel", "touchstart", "keydown"] as const) {
      addEventListener(type, start, { once: true, passive: true, signal });
    }
    down.addEventListener("pointerenter", () => void prefetch().catch(() => {}), { once: true, passive: true, signal });
    down.addEventListener("focus", () => void prefetch().catch(() => {}), { once: true, passive: true, signal });
  }
  const near = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) start();
  }, { rootMargin: "0px 0px -12% 0px" });
  near.observe(frameEl);
  const seen = new IntersectionObserver((entries) => {
    visible = entries.some((e) => e.isIntersecting);
    stage?.setPaused(!visible);
    water?.setBusy(visible && stage !== null);
  });
  seen.observe(frameEl);

  /**
   * Where each slide runs on the page, in scroll pixels. A slide starts `LEAD` screens before its top reaches the top of
   * the screen and ends when it unpins. `stops` turns scroll into steps of the walk for the night: 0 at the top, then 1
   * to 7 as each slide stands in the middle of the screen. The frame opens over the last screen from `open[0]` to
   * `open[1]`, while the last slide comes up from the bottom of the screen to its top.
   */
  type Span = { el: HTMLElement; id: SlideId; start: number; end: number; staged: boolean; tall: boolean; vars: string; near: boolean };
  let spans: Span[] = [];
  let stops: [number, number][] = [[0, 0]];
  let open: [number, number] = [Infinity, Infinity];
  let approach = 1;
  let screen = innerHeight;
  function measure(): void {
    const view = screen = innerHeight;
    const offset = scrollY;
    approach = rail.getBoundingClientRect().top + offset;
    const style = getComputedStyle(dock);
    swarm?.measure(parseFloat(style.top) + parseFloat(style.paddingTop));
    const tail = Math.max(0, Math.round(beats.at(-1)!.offsetHeight - finaleSpace.offsetHeight + (wide.matches ? Math.max(18, Math.min(28, view * 0.028)) : 0)));
    arrival = -1;
    stops = [[0, 0]];
    spans = beats.map((el, i) => {
      const { top, bottom } = el.getBoundingClientRect();
      const at = top + offset;
      stops.push([Math.max(stops.at(-1)![0] + 1, (top + bottom) / 2 + offset - view / 2), i + 1]);
      // A slide taller than the screen cannot pin whole, so it scrolls as a page and shows at once.
      const text = el.querySelector<HTMLElement>(".beat-text")!;
      const tall = el.dataset.slide !== "finale" && text.offsetHeight > view - 120;
      const id = el.dataset.slide as SlideId;
      const staged = !reducedMotion && wide.matches && !tall && id !== "finale";
      const prior = spans[i];
      return { el, id, start: at - LEAD * view, end: at + (bottom - top) - view, staged, tall, vars: prior?.vars ?? "", near: prior?.near ?? false };
    });
    for (const span of spans) span.el.toggleAttribute("data-tall", span.tall);
    rail.style.setProperty("--after-stage", `${tail}px`);
    const finale = spans.at(-1)!;
    open = [finale.start + LEAD * view - view, finale.start + LEAD * view];
    wake();
  }

  let frame = 0;
  let last = 0;
  let y = -1;
  let velocity = 0;
  let arrival = -1;
  let opened = -1;
  function draw(_now: number): void {
    // One direct rAF sample of the latest scroll position (eliminates double smoothing with the 3D stage).
    const target = Math.max(0, scrollY);
    y = target;
    velocity = 0;

    const entry = swarm ? progressIn(y, 0, approach) : 1;
    if (swarm && entry !== arrival) {
      arrival = entry;
      swarm.draw(entry, stage);
      dock.style.opacity = String(ease(.55, .91, entry));
      host.style.setProperty("--districts", String(ease(.88, 1, entry)));
      frameEl.inert = entry < .75;
      pill.tabIndex = entry < .75 ? -1 : 0;
    }

    night = nightAt(through(stops, y), root.dataset.theme === "dark" ? DUSK.dark : DUSK.light);
    water?.setNight(night);
    stage?.setNight(night);
    // Let the horizon emblems take the place of the scroll cue.
    root.toggleAttribute("data-scrolled", target > 24);

    // Each slide stages its own title, words, figure and chip from its own progress, and fades as it leaves.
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
      // The last finding gives way to the opening frame instead (`--ft`).
      const stays = s && span.id !== "secret-order" ? staysAt((y - span.end) / screen).toFixed(4) : "1";
      const vars = `${values.join(";")};${stays}`;
      if (vars !== span.vars) {
        span.vars = vars;
        STAGE_VARS.forEach(([, name], i) => span.el.style.setProperty(name, values[i]!));
        span.el.style.setProperty("--p-stay", stays);
      }
      // Only the slides on or next to the screen hold layers of their own.
      const near = span.staged && y > span.start - screen * 0.25 && y < span.end + screen;
      if (near !== span.near) {
        span.near = near;
        span.el.toggleAttribute("data-near", near);
      }
    }

    // The frame opens with the scroll from the right column into the theater over the doors.
    const t = progressIn(y, open[0], open[1]);
    const ft = reducedMotion ? (t >= 0.5 ? 1 : 0) : cubic(t);
    if (ft !== opened) {
      opened = ft;
      rail.style.setProperty("--ft", ft.toFixed(4));
      walk.classList.toggle("is-opening", ft > 0);
      walk.classList.toggle("is-wide", ft >= 0.999);
    }

    if (active) {
      if (active.id !== current && Math.abs(target - y) < screen * RUSHING) {
        current = active.id;
        present();
      }
      // The camera runs from the start of a slide to the start of the next, and through the last one until the frame is open.
      const next = spans[spans.indexOf(active) + 1]?.start ?? open[1];
      stage?.setScrollProgress?.(active.id, progressIn(y, active.start, next));
      // The first slide sweeps its curtain from the live city to the lens of the swarm. Past it the lens stays.
      const share = active.id === "intro" ? curtainAt(activeP) : 1;
      stage?.setCurtain?.(reducedMotion ? (share >= 0.5 ? 1 : 0) : share);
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
  resized.observe(home);
  for (const text of walk.querySelectorAll(".beat-text")) resized.observe(text);
  const theme = new MutationObserver(wake);
  theme.observe(root, { attributeFilter: ["data-theme"] });

  return () => {
    off.abort();
    cancelAnimationFrame(frame);
    near.disconnect();
    seen.disconnect();
    swarm?.remove();
    resized.disconnect();
    theme.disconnect();
    stage?.dispose();
    water?.stop();
    for (const part of [walk, down]) part.remove();
    root.removeAttribute("data-scrolled");
  };
}
