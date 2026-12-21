// Run against a Pages build served from /mantice/, like test_pages_static.cjs.
const {chromium} = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");

const root = new URL(process.env.MANTICE_PAGES_TEST_URL || "http://127.0.0.1:8916/mantice/");
const presets = [
  ["Slow Beating Study", "Beating", 20],
  ["Harmonic Lantern", "Brightness", 36],
  ["Tidal Glass", "Motion", 30],
  ["Copper Room", "Distance", 10],
];

(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM || "/usr/bin/chromium"});
  try {
    const page = await browser.newPage({acceptDownloads: true});
    const errors = [];
    const railway = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.hostname.endsWith(".up.railway.app")) railway.push(url.pathname);
      return url.origin === root.origin ? route.continue() : route.abort();
    });
    await page.addInitScript(() => localStorage.setItem("mantice_first_breath_complete_v1", "1"));
    await page.goto(root.href);
    await page.waitForFunction(() => browserPreset && currentParams && dspTrialTools);
    const essentials = page.locator(".preset-category").filter({has:page.getByText("essentials",{exact:true})});
    const morphingCategory = page.locator("#preset-category-morphing");
    assert.equal(await page.getByText("Drone Studies", {exact:true}).count(), 0);
    for (const [name] of presets) {
      assert.equal(await essentials.locator(":scope > .preset-item").filter({hasText:new RegExp("^" + name + "$")}).count(), 1);
    }
    assert.ok(await morphingCategory.evaluate(el => el.previousElementSibling?.querySelector("summary").textContent === "essentials"));
    const gesture = page.locator("#preset-gesture");
    const slider = gesture.locator("input");

    async function load(name) {
      await page.evaluate(async name => {
        const preset = allPresets.find(p => p.source === "official" && p.name === name);
        await loadPreset(preset.path, null, {track: false});
      }, name);
    }

    async function exportWav(rate, seconds) {
      const [download] = await Promise.all([
        page.waitForEvent("download", {timeout: 120000}),
        page.evaluate(() => doRender()),
      ]);
      const audio = await fs.readFile(await download.path());
      await download.delete();
      assert.equal(audio.toString("ascii", 0, 4), "RIFF");
      assert.equal(audio.readUInt32LE(24), rate);
      assert.equal(audio.readUInt16LE(22), 2);
      assert.equal(audio.readUInt16LE(34), 16);
      assert.equal(audio.length, 44 + rate * seconds * 4);
      return audio.subarray(44);
    }

    async function waitForAudio() {
      await page.waitForFunction(() => {
        if (!browserSession?.started) return false;
        const {meter, meterData} = monitorOutputsByContext.get(browserSession.context);
        meter.getFloatTimeDomainData(meterData);
        return meterData.every(Number.isFinite) && meterData.some(sample => Math.abs(sample) > 1e-6);
      });
    }

    for (const [name, control, initial] of presets) {
      await load(name);
      assert.ok(await gesture.isVisible());
      assert.equal(await gesture.locator("label").textContent(), control);
      assert.equal(await slider.inputValue(), String(initial));
      await page.evaluate(() => doPreview({seed: 41001}));
      await waitForAudio();
      if (name === "Harmonic Lantern") {
        assert.equal(await page.evaluate(() => currentParams.layers[1].band), "mid");
      }
      const voiceKey = await page.evaluate(() => browserSession.voice.key);
      await slider.fill("100");
      await page.waitForTimeout(500);
      if (name === "Harmonic Lantern") {
        assert.deepEqual(await page.evaluate(() => {
          const {fm_index, volume_db} = currentParams.layers[1];
          return [fm_index, volume_db, dspVariants.includes("gestures") ? browserSession.voice.key : null];
        }), [3.2, 3, (await page.evaluate(() => dspVariants.includes("gestures"))) ? voiceKey : null]);
      }
      await waitForAudio();
      await page.evaluate(() => doUndo());
      assert.equal(await slider.inputValue(), String(initial));
      await page.evaluate(() => {
        stopAudio();
        $("duration").value = 5;
        $("format").value = "wav";
        $("seed-value").value = 41001;
      });
      await slider.fill("0");
      const low = await exportWav(22050, 5);
      await slider.fill("100");
      const high = await exportWav(22050, 5);
      assert.ok(low.some(Boolean) && high.some(Boolean));
      assert.ok(!low.equals(high), control + " did not change the fixed-seed export");
      console.log(name + " passed playback, gesture undo, and distinct fixed-seed exports");
    }

    await load("Simple Drone");
    assert.ok(await gesture.getByRole("slider", {name: "FM depth"}).isVisible());
    const shortcut = morphingCategory.getByRole("link", {name: "Night Crossing", exact:true});
    await shortcut.click();
    await page.locator("#journey-card").getByRole("button", {name: "Night Crossing", exact: true}).waitFor();
    await page.waitForFunction(() => currentJourney.steps.length === 3);
    assert.ok(await page.locator("#journey-card h2").evaluate(el => el === document.activeElement));
    const journey = await page.evaluate(() => ({
      steps: currentJourney.steps.map(step => [
        step.presetName, step.holdMin * 60, step.morphMin * 60, Boolean(step.presetParams),
      ]),
      loop: currentJourney.loop,
      total: _journeyTotalSeconds(),
    }));
    assert.deepEqual(journey, {
      steps: [["Slow Beating Study", 18, 9, true], ["Tidal Glass", 18, 12, true], ["Copper Room", 24, 0, true]],
      loop: "none",
      total: 81,
    });
    await page.evaluate(() => { currentJourney.steps[0].holdMin += 1; });
    page.once("dialog", dialog => dialog.dismiss());
    await shortcut.click();
    assert.equal(await page.evaluate(() => _journeyTotalSeconds()), 141);
    await page.evaluate(() => { currentJourney.steps[0].holdMin -= 1; });
    // Start the full Journey, then export it through both crossfades.
    await page.evaluate(() => { doPreview(); });
    await page.waitForFunction(() => $("status").textContent.includes("Browser Audio journey · seed"));
    const audio = await exportWav(48000, 81);
    for (const seconds of [8, 22, 36, 51, 65]) {
      const offset = seconds * 48000 * 4;
      assert.ok(audio.subarray(offset, offset + 48000 * 4).some(Boolean));
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(railway, []);
    console.log("Started Night Crossing and exported all 81 seconds with audio in both crossfades. Zero Railway requests.");
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
