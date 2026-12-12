// Run against local dev FastAPI. No server audio is rendered in this test.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { createHash } = require('node:crypto');
const root = 'http://127.0.0.1:' + (process.env.MANTICE_TEST_PORT || 8913);

async function verify() {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM || '/usr/bin/chromium'});
  try {
    const page = await browser.newPage();
    const errors = [], fallbacks = [];
    page.on('pageerror', e => { errors.push(e.message); console.log(e.message); });
    page.on('console', m => { if (m.text().includes('browser export')) console.log(m.text()); });
    await page.route(url => url.origin !== root, route => route.abort());
    await page.route('**/api/render', route => {
      fallbacks.push(route.request().postDataJSON());
      return route.fulfill({status: 503, json: {error: 'intercepted fallback'}});
    });
    await page.goto(root);
    await page.waitForFunction(() => browserPreset && currentParams);
    await page.evaluate(() => { $('playback-engine').value = 'browser'; });
    const presets = await page.evaluate(() => allPresets.filter(p => p.source === 'official'));
    async function load(name) {
      await page.evaluate(path => loadPreset(path, null, {track: false}), presets.find(p => p.name === name).path);
    }
    async function download(seconds, seed = 0, balanced = true) {
      const [file] = await Promise.all([
        page.waitForEvent('download', {timeout: 180000}),
        page.evaluate(async ({seconds, seed, balanced}) => {
          $('duration').value = seconds;
          $('seed-value').value = seed;
          setToggle('seed-lock', true);
          setToggle('normalize-loudness-toggle', balanced);
          await doRender();
        }, {seconds, seed, balanced}),
      ]);
      const data = await fs.readFile(await file.path());
      assert.equal(fallbacks.length, 0);
      assert.equal(data.length, 44 + Math.round(22050 * seconds) * 4);
      assert.equal(data.readUInt32LE(4), data.length - 8);
      assert.equal(data.readUInt32LE(40), data.length - 44);
      assert.equal(data.readUInt32LE(24), 22050);
      assert.equal(data.readUInt16LE(22), 2);
      assert.equal(data.readUInt16LE(34), 16);
      const peaks = [0, 0];
      for (let i = 44; i < data.length; i += 2) {
        const c = (i / 2) % 2;
        peaks[c] = Math.max(peaks[c], Math.abs(data.readInt16LE(i)));
      }
      assert.ok(peaks.every(p => p > 0 && p <= 29207), String(peaks));
      if (process.env.MANTICE_TEST_WAV && seconds > 30) await fs.writeFile(process.env.MANTICE_TEST_WAV, data);
      await file.delete();
      return createHash('sha256').update(data).digest('hex');
    }
    if (process.env.MANTICE_CATALOG) {
      assert.ok(presets.length >= 70);
      for (const p of presets) {
        await load(p.name);
        await download(5, 314);
        console.log('passed', p.name);
      }
    }
    await load('Simple Drone');
    await page.evaluate(() => doPreview({seed: 0}));
    await page.waitForFunction(() => browserSession?.started);
    const previewRequest = await page.evaluate(() => {
      $('duration').value = 30;
      const request = browserWavRequest(collectParams(), 'wav', false, true);
      return [request.seed, Boolean(request.fixed)];
    });
    assert.deepEqual(previewRequest, [0, false]);
    const original = await download(7, 0);
    assert.equal(await download(7, 0), original);
    assert.notEqual(await download(7, 1), original);
    assert.notEqual(await download(7, 0, false), original);
    await page.evaluate(() => { currentParams.layers[0].root *= 1.25; currentParams.layers[1].muted = true; });
    assert.notEqual(await download(7, 0), original);
    console.log('Seed zero, repeatability, loudness and edits passed');
    await load('Abyssal Dread');
    await download(Number(process.env.MANTICE_TEST_SECONDS || 31), 435);
    console.log('Longer reverb export passed');
    const yaml = await fs.readFile('shared/Aeolian_Resonance_20260528_9884aa.yaml', 'utf8');
    for (const [endpoint, body] of [['preset/load-yaml', {yaml}], ['generate', {seed: 555, mood: 'dark', allowed_types: ['granular']} ]]) {
      const result = await (await page.request.post(root + '/api/' + endpoint, {data: body})).json();
      assert.ok(result.ok);
      await page.evaluate(params => loadGalleryPreset({id: 'local-fixture', params}), result.params);
      await download(6, 99999);
      console.log(endpoint, 'passed without preview');
    }
    await load('Glacial Pressure');
    const render = page.evaluate(() => { $('duration').value = 3600; return doRender(); });
    await page.waitForFunction(() => browserRender && $('status').textContent.includes('Stop to cancel'));
    await page.evaluate(() => stopAudioAndMaybeSupport());
    await render;
    assert.equal(fallbacks.length, 0);
    await page.route('**/api/browser-audio/impulse/*', r => r.abort());
    await page.evaluate(async () => {
      $('duration').value = 8;
      await doRender();
      $('format').value = 'flac';
      await doRender();
      $('format').value = 'wav';
      setToggle('hires-toggle', true);
      await doRender();
      setToggle('hires-toggle', false);
      currentParams.layers[0].phaser_wet = 0.4;
      await doRender();
    });
    assert.equal(fallbacks.length, 4);
    assert.equal(fallbacks[0].params.duration, 8);
    assert.equal(fallbacks[0].seed, 99999);
    assert.equal(fallbacks[1].format, 'flac');
    assert.equal(fallbacks[2].hires, true);
    assert.deepEqual(errors, []);
    console.log('Cancellation and fallback passed');
  } finally { await browser.close(); }
}
verify().catch(e => { console.error(e); process.exitCode = 1; });
