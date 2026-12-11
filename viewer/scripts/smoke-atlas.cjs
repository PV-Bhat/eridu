const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");

// Reuse the browser already installed by the static city audit.
module.exports = async function checkAtlas(browser, root, classroom) {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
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
    assert.deepEqual(errors, []);
    console.log("Atlas, pair comparison and offline lesson passed");
  } finally {
    await page.close();
  }
};
