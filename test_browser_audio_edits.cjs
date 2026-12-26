// Run against local dev FastAPI. Exercise UI events and the actual post-limiter meter.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const root = 'http://127.0.0.1:' + (process.env.MANTICE_TEST_PORT || 8913);

async function verify() {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM || '/usr/bin/chromium'});
  try {
    const page = await browser.newPage({viewport: {width: 1440, height: 950}});
    const errors = [], streams = [], impulses = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('websocket', ws => streams.push(ws.url()));
    page.on('request', request => {
      if (request.url().includes('/impulse/')) impulses.push(request.url());
    });
    await page.route(url => url.origin !== root, route => route.abort());
    await page.goto(root);
    assert.equal(await page.locator('#playback-engine').count(), 0);
    const load = async name => {
      await page.waitForFunction(name => allPresets.some(p => p.name === name), name);
      await page.evaluate(async name => {
        await loadPreset(allPresets.find(p => p.name === name).path, null, {track: false});
      }, name);
    };
    const slider = async (id, value) => page.locator('#' + id).evaluate((input, value) => {
      input.dispatchEvent(new MouseEvent('mousedown'));
      input.value = value;
      input.dispatchEvent(new Event('input', {bubbles: true}));
    }, value);
    const settled = async () => {
      await page.waitForFunction(() => browserSession?.started &&
        browserSession.voice.key === currentBrowserPlan(collectParams()).key, null, {timeout: 6000});
    };
    await load('Simple Drone');
    await page.evaluate(() => doPreview({seed: 321}));
    await settled();
    await page.locator('#lp-filter_type').selectOption('hp', {force: true});
    await settled();
    assert.equal(await page.evaluate(() => currentBrowserPlan(collectParams()).mix[0].filter_type), 'hp');
    await page.evaluate(() => stopAudio());
    await load('Simple Drone');
    await slider('lp-root', 90);
    // Seed 15 selects the unison ratio for all six voices of the first layer.
    await page.evaluate(() => {
      currentParams.layers[1].muted = true;
      return doPreview({seed: 15});
    });
    await settled();
    const context = await page.evaluateHandle(() => browserSession.context);
    async function checkPitch(expected) {
      const peak = await page.evaluate(async () => {
        const analyser = browserSession.context.createAnalyser();
        analyser.fftSize = 16384;
        analyser.smoothingTimeConstant = 0;
        spectrumAnalyser.connect(analyser);
        // Measure after the old voice fades out and the FFT contains only the new pitch.
        const end = analyser.context.currentTime + Number($('live-xfade').value) +
          analyser.fftSize / analyser.context.sampleRate;
        const deadline = performance.now() + 10000;
        while (analyser.context.currentTime < end && performance.now() < deadline) {
          await new Promise(resolve => setTimeout(resolve, 50));
        }
        const bins = new Float32Array(analyser.frequencyBinCount);
        analyser.getFloatFrequencyData(bins);
        spectrumAnalyser.disconnect(analyser);
        return bins.indexOf(Math.max(...bins)) * analyser.context.sampleRate / analyser.fftSize;
      });
      console.log('Requested Hz', expected, 'peak Hz', peak);
      assert.ok(Math.abs(peak - expected) < 4);
    }
    const audible = async expected => {
      await page.waitForFunction(expected => {
        const {meter, meterData} = monitorOutputsByContext.get(browserSession.context);
        meter.getFloatTimeDomainData(meterData);
        return meterData.every(Number.isFinite) && meterData.some(x => Math.abs(x) > 1e-6) === expected;
      }, expected, {timeout: 4000});
    };
    await audible(true);
    await checkPitch(90);
    await page.evaluate(() => { currentParams.layers.forEach(l => l.muted = true); liveReload(); });
    await audible(false);
    await page.evaluate(() => { currentParams.layers[0].muted = false; liveReload(); });
    await audible(true);
    await slider('lp-root', 110);
    await settled();
    await page.evaluate(() => doUndo());
    await settled();
    assert.equal(await page.evaluate(() => currentParams.layers[0].root), 90);
    await page.evaluate(() => doRedo());
    await settled();
    assert.equal(await page.evaluate(() => currentParams.layers[0].root), 110);
    await checkPitch(110);
    await page.evaluate(() => {
      for (const root of [120, 130, 140, 150]) {
        currentParams.layers[0].root = root;
        liveReload();
      }
    });
    await settled();
    await slider('lp-fm_index', 1.2);
    await settled();
    await page.locator('#lp-filter_type').selectOption('bp', {force: true});
    await settled();
    assert.ok(await page.evaluate(c => browserSession.context === c && currentSeed === 15, context));
    await audible(true);
    await page.evaluate(() => stopAudio());
    await load('Abyssal Dread');
    await page.evaluate(() => doPreview({seed: 123}));
    await settled();
    const before = impulses.length;
    await slider('reverb-mix', 0.6);
    await settled();
    await page.evaluate(() => doUndo());
    await settled();
    assert.equal(await page.evaluate(() => collectParams().reverb.mix), 0.35);
    await page.evaluate(() => doRedo());
    await settled();
    assert.equal(await page.evaluate(() => collectParams().reverb.mix), 0.6);
    await slider('comp-ratio', 4);
    await settled();
    await slider('earth-pressure', 0.3);
    await settled();
    assert.equal(await page.evaluate(() => browserVoicePlan(collectParams()).config.preset.master.comp.ratio), 4);
    assert.equal(await page.evaluate(() => browserVoicePlan(collectParams()).config.preset.earth.pressure), 0.3);
    await slider('saturation-slider', 0.5);
    await settled();
    assert.equal(impulses.length, before);
    await page.evaluate(() => {
      currentParams.layers[0].root += 1;
      liveReload();
      stopAudio();
    });
    await page.waitForTimeout(2200);
    assert.ok(await page.evaluate(() => !browserSession && !isStreaming));
    assert.deepEqual(errors, []);
    assert.deepEqual(streams, []);
    console.log('Pre-play edit, mute, undo/redo, rapid changes, FM, BP, seed, reverb reuse and Stop passed');
  } finally { await browser.close(); }
}
verify().catch(error => { console.error(error); process.exitCode = 1; });
