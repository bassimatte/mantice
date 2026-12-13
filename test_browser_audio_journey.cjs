// Run against local dev FastAPI. No server audio or shared preset mutations.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const {readFile} = require('node:fs/promises');
const {createHash} = require('node:crypto');
const root = 'http://127.0.0.1:' + (process.env.MANTICE_TEST_PORT || 8913);

async function verify() {
  const {timeline, gain} = await import('./engine/static/browser-audio/journey.mjs');
  for (const rate of [44100, 48000]) {
    const steps = [1, 2, 0].map((hold_s, i) => ({hold_s, morph_s: [0, 1, 4][i]}));
    const {spans, frames} = timeline(steps, 'pingpong', rate);
    assert.deepEqual(spans.map(s => s.index), [0, 1, 2, 1, 0]);
    assert.equal(frames, 16 * rate);
    assert.equal(gain(spans[2], rate * 3.75), 0.15625);
    for (let i = 0; i < frames; i += 29) {
      assert(Math.abs(spans.reduce((sum, s) => sum + gain(s, i), 0) - 1) < 1e-8);
    }
  }
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM || '/usr/bin/chromium'});
  try {
    const page = await browser.newPage();
    const errors = [], fallbacks = [], sockets = [];
    page.on('pageerror', e => { errors.push(e.message); console.error(e); });
    page.on('console', m => { if (m.text().includes('[browser journey')) console.log(m.text()); });
    await page.route(url => url.origin !== root, route => route.abort());
    await page.routeWebSocket('**/ws/journey', socket => {
      socket.onMessage(msg => sockets.push(JSON.parse(msg)));
    });
    await page.route('**/api/render-journey', route => {
      fallbacks.push(route.request().postDataJSON());
      return route.fulfill({status:503, json:{error:'intercepted'}});
    });
    await page.goto(root);
    await page.waitForFunction(() => browserPreset && currentParams);
    await page.evaluate(async () => {
      $('format').value = 'wav';
      setToggle('seed-lock', true);
      currentJourney.steps = ['Simple Drone', 'Glacial Pressure'].map(name => ({
        presetPath: allPresets.find(p => p.name === name).path, holdMin: 1/60, morphMin: 0.05,
      }));
      const first = currentJourney.steps[0];
      first.presetParams = (await api('/api/preset/load?path=' + encodeURIComponent(first.presetPath))).params;
      first.presetParams.layers[0].volume_db = -13;
      first.presetParams.automation = {
        reverb_decay_trim: {enabled:true, breakpoints:[{t:0,value:0.2},{t:1,value:0.9}]},
        shimmer_wet: {enabled:true, breakpoints:[{t:0,value:0},{t:1,value:0.35}]},
        master_air_db: {enabled:true, breakpoints:[{t:0,value:-3},{t:1,value:3}]},
        master_output_db: {enabled:true, breakpoints:[{t:0,value:-6},{t:1,value:0}]},
        saturation: {enabled:true, breakpoints:[{t:0,value:0.1},{t:1,value:0.6}]},
      };
      first.presetParams.layers[0].automation = {
        volume_db: {enabled:true, breakpoints:[{t:0,value:-36},{t:1,value:-6}]},
        distortion_drive: {enabled:true, breakpoints:[{t:0,value:0},{t:1,value:0.8}]},
        chorus_rate: {enabled:true, breakpoints:[{t:0,value:0.1},{t:1,value:4}]},
        detune_cents: {enabled:true, breakpoints:[{t:0,value:2},{t:1,value:30}]},
        granular_position: {enabled:true, breakpoints:[{t:0,value:0.1},{t:1,value:0.9}]},
      };
      renderJourneyCard();
    });
    async function download(loop, seconds, seed = 0) {
      const [file] = await Promise.all([
        page.waitForEvent('download', {timeout: 60000}),
        page.evaluate(async ({loop, seconds, seed}) => {
          currentJourney.loop = loop;
          $('seed-value').value = seed;
          renderJourneyCard();
          if (_journeyTotalSeconds() !== seconds) throw Error('Duration mismatch');
          await doRender();
        }, {loop, seconds, seed}),
      ]);
      const data = await readFile(await file.path());
      assert.equal(data.readUInt32LE(24), 48000);
      assert.equal(data.readUInt16LE(22), 2);
      assert.equal(data.length, 44 + 48000 * 4 * seconds);
      assert.equal(data.readUInt32LE(40), data.length - 44);
      let peak = 0;
      for (let i = 44; i < data.length; i += 2) peak = Math.max(peak, Math.abs(data.readInt16LE(i)));
      assert.equal(peak, Math.round(32767 * 0.95));
      console.log(loop, seconds, seed, peak);
      return createHash('sha256').update(data).digest('hex');
    }
    const first = await download('none', 5);
    assert.equal(await download('none', 5), first);
    assert.notEqual(await download('none', 5, 1), first);
    await page.evaluate(() => {
      const params = currentJourney.steps[0].presetParams;
      params.shimmer.wet = 0.45;
      params.flanger.wet = 0.35;
      Object.assign(params.layers[0], {phaser_wet: 0.6, distortion_drive: 0.5});
    });
    const effected = await download('none', 5);
    assert.notEqual(effected, first);
    await page.evaluate(() => {
      currentJourney.steps[0].presetParams.layers[0].automation = {volume_db:{
        enabled:true, breakpoints:[{t:0, value:-36}, {t:1, value:-6}],
      }};
    });
    assert.notEqual(await download('none', 5), effected);
    await download('loop', 8);
    await download('pingpong', 9);
    await page.evaluate(() => {
      window.seen = [];
      window.audible = [];
      window.sampleTimer = setInterval(() => {
        if (!isStreaming || _currentMorphingStep < 0) return;
        if (seen.at(-1) !== _currentMorphingStep) seen.push(_currentMorphingStep);
        const {meter, meterData} = monitorOutputsByContext.get(streamingCtx);
        meter.getFloatTimeDomainData(meterData);
        if (meterData.some(x => Math.abs(x) > 1e-6)) audible[seen.length - 1] = true;
      }, 50);
      void doPreview();
    });
    await page.waitForFunction(() => $('status').textContent === 'Journey complete', null, {timeout:25000});
    assert.deepEqual(await page.evaluate(() => {
      clearInterval(sampleTimer);
      return [seen, audible, streamingCtx, _currentMorphingStep];
    }), [[0, 1, 0], [true, true, true], null, -1]);
    await page.evaluate(() => { void doJourneyPreview(); });
    await page.waitForFunction(() => journeyController && isStreaming);
    await page.evaluate(async () => {
      stopAudioAndMaybeSupport();
      currentJourney.steps[0].holdMin = 60;
      const rendering = doRender();
      await new Promise(resolve => setTimeout(resolve, 600));
      stopAudioAndMaybeSupport();
      await rendering;
    });
    assert.equal(await page.textContent('#status'), 'Journey export cancelled');
    assert.deepEqual([fallbacks, sockets], [[], []]);
    await page.evaluate(async () => {
      currentJourney.steps[0].holdMin = 1/60;
      currentJourney.steps[0].presetParams.layers[0].filter_type = 'unsupported';
      await doRender();
      void doPreview();
    });
    await page.waitForFunction(() => $('status').textContent.includes('Journey stopped'));
    assert.deepEqual([fallbacks, sockets], [[], []]);
    assert.deepEqual(errors, []);
    console.log('Journey live, preview, export, Stop and unsupported settings passed');
  } finally { await browser.close(); }
}
verify().catch(error => { console.error(error); process.exitCode = 1; });
