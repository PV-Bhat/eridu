// Run from viewer/ after the production build, with a preview server and Playwright installed.
// QA_URL, PW_PATH and QA_BROWSER can point to an existing preview, Playwright install and browser.
const { chromium } = require(process.env.PW_PATH || "playwright");
const fs = require("node:fs"),
  sharp = require("sharp"),
  assert = require("node:assert/strict");
const out = "output/playwright/round2/";
const mode = process.argv[2] || "city",
  record = mode === "city",
  mobile = mode === "mobile";
const url = process.env.QA_URL || "http://localhost:4194/";
const viewport =
  mode === "hero"
    ? { width: 1920, height: 1080 }
    : mobile
      ? { width: 390, height: 844 }
      : { width: 1440, height: 900 };
const report = { mode, viewport, steps: [], errors: [] };
fs.mkdirSync(out, { recursive: true });
// Register local image patches independently. A passing match must be both close
// to the expected position and visually similar, even with moving birds or clouds.
async function matchHero(poster, live) {
  const pixels = async (png) => sharp(png).greyscale().raw().toBuffer();
  const [ref, actual] = await Promise.all([pixels(poster), pixels(live)]);
  const w = viewport.width;
  function register(x, y, width, height) {
    let best = { error: Infinity, x: 0, y: 0 };
    for (let dy = -40; dy <= 40; dy++) {
      for (let dx = -40; dx <= 40; dx++) {
        let diff = 0;
        for (let j = y; j < y + height; j += 2) {
          for (let i = x; i < x + width; i += 2) {
            const q = j * w + i;
            diff += Math.abs(ref[q] - actual[q + dy * w + dx]);
          }
        }
        const error = (4 * diff) / (width * height);
        if (error < best.error) best = { x: dx, y: dy, error };
      }
    }
    return best;
  }
  return { dome: register(1100, 558, 170, 100), horizon: register(1390, 637, 350, 55) };
}
async function check() {
  const b = await chromium.launch({
    executablePath: process.env.QA_BROWSER,
    headless: false,
    args: [
      "--disable-backgrounding-occluded-windows",
      "--disable-renderer-backgrounding",
      "--disable-background-timer-throttling",
    ],
  });
  const ctx = await b.newContext({
    viewport,
    reducedMotion: record ? "no-preference" : "reduce",
    recordVideo: record ? { dir: out, size: viewport } : undefined,
  });
  const p = await ctx.newPage(),
    video = p.video();
  const wait = (ms) => p.waitForTimeout(ms),
    button = (text) => p.getByRole("button", { name: text, exact: true });
  const snap = async (name) => p.screenshot({ path: out + mode + "-" + name + ".png", timeout: 20000 });
  const activate = async (el) => (mode === "keyboard" ? el.press("Enter") : el.click());
  const next = async () => {
    await button("Continue").waitFor();
    if (
      mode === "keyboard" &&
      !(await p.evaluate(() => document.activeElement?.closest("button,input,textarea") != null))
    )
      await p.keyboard.press("Enter");
    else await activate(button("Continue"));
  };
  p.setDefaultTimeout(45000);
  p.on("pageerror", (e) => report.errors.push(e.message));
  p.on("console", (m) => {
    if (m.type() === "error") report.errors.push(m.text().slice(0, 200));
  });
  if (mode === "keyboard") await p.addInitScript(() => localStorage.setItem("eridu.atlas.theme", "dark"));
  try {
    await p.goto(url, { waitUntil: "domcontentloaded" });
    await p.waitForSelector("[data-presented=true]");
    await wait(1400);
    report.renderer = await p.evaluate(() => {
      let gl = document.querySelector(".obs-canvas").getContext("webgl2");
      return gl.getParameter(gl.getExtension("WEBGL_debug_renderer_info").UNMASKED_RENDERER_WEBGL);
    });
    assert.doesNotMatch(report.renderer, /swiftshader|llvmpipe|software/i);
    const landing = p.locator(".open-eridu-landing");
    assert.equal(await landing.evaluate((el) => el.scrollTop), 0);
    const homepage = await snap("hero");
    if (mode === "hero") {
      const staticPage = await b.newPage({ viewport, javaScriptEnabled: false });
      await staticPage.goto(url);
      const main = staticPage.locator("main.lab-static");
      assert.equal(await main.evaluate((el) => el.scrollTop), 0);
      await staticPage.locator("h1").waitFor();
      const poster = await staticPage.screenshot({ path: out + "hero-poster.png" });
      const text = await main.innerText();
      assert.match(text, /Day 167/);
      assert.match(text, /Solo equivalents/);
      await staticPage.locator(".lab-experiment").scrollIntoViewIfNeeded();
      assert(await main.evaluate((el) => el.scrollTop > 0));
      await staticPage.screenshot({ path: out + "hero-static-results.png" });
      await staticPage.close();
      report.alignment = await matchHero(poster, homepage);
      console.log(report.alignment);
      const { dome, horizon } = report.alignment;
      assert(Math.hypot(dome.x, dome.y) <= 24 && dome.error < 20);
      assert(Math.abs(horizon.y) <= 12 && horizon.error < 20);
      assert.deepEqual(report.errors, []);
      report.passed = true;
      return;
    }
    if (mode === "beacon" || mobile) {
      report.scroll = [];
      for (const selector of [".lab-experiment", ".lab-doors", ".lab-bars", ".lab-plot"]) {
        const top = await p.locator(selector).evaluate((el) => {
          const root = el.closest("main");
          root.scrollTop += el.getBoundingClientRect().top - 105;
          return root.scrollTop;
        });
        assert(top > 0);
        await wait(400);
        assert.equal(await landing.evaluate((el) => el.scrollTop), top);
        report.scroll.push([selector, top]);
        await snap(selector.slice(5));
      }
      const frames = () => p.evaluate(() => window.__ERIDU_RENDER_COUNT);
      const count = await frames();
      await wait(400);
      assert.equal(await frames(), count);
      await landing.evaluate((el) => (el.scrollTop = 0));
      await wait(500);
    }
    await p.evaluate(() => {
      window.riseSamples = [];
      function measure(t) {
        if (!document.querySelector("#arrival").hidden)
          window.riseSamples.push([
            t,
            window.__ERIDU_ARRIVAL__.getProgress(),
            document.querySelector(".arrival-sun-svg").getBoundingClientRect().y,
          ]);
        requestAnimationFrame(measure);
      }
      requestAnimationFrame(measure);
    });
    await button("Start the tutorial").click();
    await p.waitForSelector('.lesson[data-step="1"][aria-busy="false"]');
    await p.waitForSelector("#arrival", { state: "hidden" });
    if (mobile) {
      await button("Menu").click();
      await p.getByRole("navigation", { name: "Play" }).waitFor();
      await snap("menu");
      await p.keyboard.press("Escape");
      await button("Menu").waitFor();
    }
    const samples = await p.evaluate(() => window.riseSamples);
    report.sunrise = {
      samples: samples.length,
      travel: Math.max(...samples.map((s) => s[2])) - Math.min(...samples.map((s) => s[2])),
    };
    fs.writeFileSync(out + mode + "-arrival.json", JSON.stringify(samples));
    console.log(report.renderer, report.sunrise);
    for (let i = 1; i <= 6; i++) {
      await p.waitForSelector('.lesson[data-step="' + i + '"][aria-busy="false"]');
      await wait(record ? 600 : 400);
      await p.waitForFunction(() => !window.__ERIDU_PROTO__.getFrameTimeStats().inFlight);
      await wait(300);
      const canvasRect = await p.locator(".obs-canvas").boundingBox(),
        card = await p.locator(".lesson").boundingBox();
      const row = { step: i, canvasRect, card };
      report.steps.push(row);
      const png = await snap("step" + i);
      const stats = await sharp(
        await sharp(png)
          .extract({ left: 0, top: viewport.height - 52, width: viewport.width, height: 52 })
          .png()
          .toBuffer(),
      ).stats();
      row.bottomDeviation = stats.channels[0].stdev;
      assert(row.bottomDeviation > 1);
      assert.equal(canvasRect.y, 0);
      assert.equal(canvasRect.height, viewport.height);
      if (mobile) assert(card.height <= viewport.height * 0.42 + 1);
      if (i <= 4) {
        const beacon = p.locator(".lesson-beacon");
        await beacon.waitFor();
        const rect = await beacon.boundingBox(),
          x = rect.x + 22,
          y = rect.y + 76;
        row.guide = { x, y };
        console.log("target", i, row.guide);
        const projection = await p.evaluate(
          (i) =>
            new Promise((resolve) => {
              const a = window.__ERIDU_PROTO__,
                f = a.getFrame(),
                seat = f.agents[14].seat;
              const trips = f.carts.filter(
                (t) =>
                  t.toKind === "agent" &&
                  t.by === "policy" &&
                  t.policyId &&
                  a.getGuideAnchor({ kind: "cart", id: t.id }),
              );
              const moss = (t) => Number(t.fromSeat === seat || t.toSeat === seat);
              trips.sort((a, b) => moss(b) - moss(a) || b.qty - a.qty || a.id.localeCompare(b.id));
              const t = [
                { kind: "castle" },
                { kind: "villa", seat },
                { kind: "building", id: seat + "-warehouse" },
                { kind: "cart", id: trips[0]?.id },
              ][i - 1];
              const stop = a.trackGuide(t, (point) => {
                stop();
                resolve({ ...point, target: t });
              });
            }),
          i,
        );
        row.projection = projection;
        row.errorPx = Math.hypot(x - projection.x, y - projection.y);
        assert(row.errorPx <= 12, "Guide outside target " + JSON.stringify(row));
        if (record) {
          const pointY = y - (i === 4 ? 0 : 14);
          assert(
            await p.evaluate(([x, y]) => document.elementFromPoint(x, y)?.matches("canvas"), [x, pointY]),
            "Target covered",
          );
          await p.mouse.move(x, pointY, { steps: 14 });
          await p.mouse.click(x, pointY);
        } else if (mode === "keyboard") {
          await beacon.focus();
          await p.keyboard.press("Enter");
        } else await beacon.click();
        await wait(700);
        row.selected = await p.evaluate(() => {
          let s = window.__ERIDU_PROTO__.getState();
          return [s.selectedBuilding?.id, s.selectedSeat, s.selectedCartId];
        });
        console.log("picked", row.selected);
        await button("Continue").waitFor({ timeout: 4000 });
        if (i === 4) {
          if (record) await wait(1400);
          for (const lens of ["trade", "city"]) {
            await activate(p.locator(".lesson-toggle"));
            await p.waitForSelector('[data-lens="' + lens + '"]');
            await wait(record ? 1100 : 300);
          }
        }
      } else if (i === 5) {
        await next();
        await p.waitForSelector('.lesson[data-phase="ready"][aria-busy="false"]');
        await wait(record ? 2650 : 700);
        const before = await snap("lights-on");
        await button("Switch off the AI").evaluate((el) =>
          el.addEventListener(
            "click",
            () => {
              const shell = document.querySelector(".obs-shell");
              const start = performance.now();
              window.shutdown = { start };
              const changes = new MutationObserver(() => {
                if (shell.dataset.lens === "score") {
                  window.shutdown.switchedAt = performance.now() - start;
                  changes.disconnect();
                }
              });
              changes.observe(shell, { attributes: true, attributeFilter: ["data-lens"] });
            },
            { once: true },
          ),
        );
        await activate(button("Switch off the AI"));
        await p.waitForFunction(() => performance.now() - window.shutdown.start >= 3020);
        report.shutdownLens = await p.locator(".obs-shell").getAttribute("data-lens");
        const after = await snap("lights-out");
        const region = (buf) =>
          sharp(buf)
            .extract({
              left: Math.floor(viewport.width * 0.5),
              top: Math.floor(viewport.height * 0.46),
              width: Math.floor(viewport.width * 0.48),
              height: Math.floor(viewport.height * 0.26),
            })
            .greyscale()
            .raw()
            .toBuffer();
        const [start, end] = await Promise.all([region(before), region(after)]);
        report.dimmerPixels = start.reduce((sum, v, j) => sum + Number(v - end[j] > 25), 0);
        await p.waitForSelector('.lesson[data-phase="scrub"]');
        await wait(record ? 2300 : 350);
        report.scoreTransitionMs = await p.evaluate(() => window.shutdown.switchedAt);
        assert.equal(await p.locator(".obs-shell").getAttribute("data-lens"), "score");
        const r = await p.locator(".lesson-curve input").boundingBox();
        if (mode === "keyboard") {
          await p.locator(".lesson-curve input").focus();
          await p.keyboard.press("End");
        } else if (record) {
          await p.mouse.move(r.x + 7, r.y + r.height / 2);
          await p.mouse.down();
          for (let j = 1; j <= 70; j++) {
            await p.mouse.move(r.x + 7 + ((r.width - 8) * j) / 70, r.y + r.height / 2);
            await wait(46);
          }
          await p.mouse.up();
        } else await button("Show me").click();
        await p.waitForSelector('[data-machine-day="400"]');
        await wait(650);
        assert.match(await p.locator(".lesson").innerText(), /851.7M/);
      } else {
        if (mode === "keyboard")
          await p.locator(".lesson-charter input").fill("Keep enough bread for the morning.");
        else await button("Keep two days of bread in reserve.").click();
        await activate(button("Seal the decree"));
        await wait(900);
        assert.match(await p.locator(".lesson").innerText(), /nobody will read it/);
      }
      row.reveal = await p.locator(".lesson").innerText();
      await snap("reveal" + i);
      await wait(record ? 1150 : 120);
      await next();
    }
    await p.waitForSelector(".graduation");
    await wait(1100);
    await snap("graduation");
    assert.match(await p.locator(".graduation").innerText(), /199 recorded cities/);
    if (mode === "beacon") {
      report.storage = await p.evaluate(() => window.__ERIDU_PROTO__.locateSite({ role: "warehouse" }));
      assert.match(report.storage.label, /warehouse/i);
    }
    if (record) {
      assert(report.sunrise.samples >= 60);
      assert(report.sunrise.travel > 1);
      assert(report.dimmerPixels > 500);
      assert.equal(report.shutdownLens, "city");
    }
    assert.deepEqual(report.errors, []);
    report.passed = true;
  } finally {
    console.log(
      JSON.stringify({
        passed: report.passed,
        errors: report.errors,
        steps: report.steps.length,
        shutdown: report.shutdownLens,
        dimmerPixels: report.dimmerPixels,
      }),
    );
    fs.writeFileSync(out + mode + ".json", JSON.stringify(report, null, 2));
    await ctx.close();
    if (video) {
      await video.saveAs(out + "walkthrough.webm");
      await video.delete();
    }
    await b.close();
  }
}
check().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
