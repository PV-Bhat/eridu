const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const { dirname, join } = require("node:path");

// Reuse the browser already installed by the static city audit.
module.exports = async function checkAtlas(browser, root, classroom) {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const errors = [];
  page.on("pageerror", e => errors.push(e.stack || e.message));
  page.on("console", msg => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  page.on("requestfailed", req => console.error("Request failed", req.url(), req.failure()));
  page.on("response", res => {
    if (res.url().startsWith("http") && (!res.url().startsWith(root) || res.status() >= 400)) {
      errors.push(res.status() + " " + res.url());
    }
  });
  const click = name => page.getByRole("button", { name, exact: true }).click();
  const day = () => page.getByRole("slider", { name: "Replay day" }).inputValue();
  try {
    await page.goto(root);
    await page.getByRole("button", {name: "Inspect Cobalt"}).waitFor();
    assert.equal(await day(), "156");
    const bytes = await page.evaluate(() => performance.getEntriesByType("resource")
      .filter(e => new URL(e.name).pathname.endsWith(".js"))
      .reduce((n, e) => n + e.decodedBodySize, 0));
    console.log("Atlas decoded script bytes", bytes);
    assert.ok(bytes > 0 && bytes < 250000, "Map must start without the observatory renderer");
    const positions = await page.locator(".ri-tag").evaluateAll(tags => tags.map(t => t.getBoundingClientRect().x));
    assert.equal(positions.length, 12);
    assert.ok(new Set(positions).size >= 6, "District labels stacked");
    await click("Pin day");
    await click("Previous day");
    assert.equal(await day(), "155");
    await click("Inspect Cobalt");
    await click("Trade");
    await page.waitForURL(/seat=S00/);
    const target = new URL(await page.getByRole("link", { name: /3D city/ }).getAttribute("href"), root);
    assert.equal(target.searchParams.get("agent"), "S00");
    assert.equal(target.searchParams.get("day"), "155");
    await page.reload();
    await page.getByText("Changes vs D156", {exact:false}).waitFor();
    assert.equal(await day(), "155");
    await page.setViewportSize({width:390,height:844});
    await click("Dusk");
    await click("Designs");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.getByRole("link", {name:"Benchmark lab"}).click();
    await page.getByRole("button", {name:/Last shared day.*163/}).waitFor();
    await click("Daily gain");
    const dl = page.waitForEvent("download");
    await click("Paired CSV");
    assert.equal((await dl).suggestedFilename(), "eridu-pair.csv");
    await page.setViewportSize({width:1280,height:800});
    await page.goto(pathToFileURL(classroom).href);
    await click("Guided tour");
    await click("Next stop");
    assert.equal(await day(), "39");
    await click("Previous day");
    assert.equal(await day(), "38");
    assert.deepEqual(await page.evaluate(() => performance.getEntriesByType("resource").map(e=>e.name)), []);
    // Use two short fixtures from the lesson to exercise the local-only file
    // reader and an early stop without requiring journals in a fresh clone.
    const example = await page.evaluate(() => {
      const replay = JSON.parse(document.getElementById("observations").textContent);
      return {...replay, days:replay.days.slice(0, 3)};
    });
    await page.goto(pathToFileURL(join(dirname(classroom), "Benchmark lab.html")).href);
    await page.getByRole("button", {name:/Last shared day.*163/}).waitFor();
    assert.equal(await page.getByText("Share comparison").count(), 0);
    await page.locator("input[type=file]").setInputFiles([2,3].map(n=>({
      name:"sample"+n+".river.json", mimeType:"application/json",
      buffer:Buffer.from(JSON.stringify({...example, run:"example"+n, days:example.days.slice(0,n)}))
    })));
    await page.getByRole("button", {name:/Last shared day.*D2$/}).waitFor();
    await page.getByRole("slider", {name:"Comparison day"}).press("End");
    await page.getByText("Outside shared days").waitFor();
    await click("Show archive");
    await page.getByRole("button", {name:/Last shared day.*163/}).waitFor();
    assert.deepEqual(await page.evaluate(() => performance.getEntriesByType("resource").map(e=>e.name)), []);
    assert.deepEqual(errors, []);
    console.log("Atlas, pair comparison, offline lesson and offline lab imports passed");
  } catch (error) {
    // Surface boot errors even when the first UI assertion times out.
    console.error("Atlas check failed at", page.url(), errors);
    throw error;
  } finally {
    await page.close();
  }
};
