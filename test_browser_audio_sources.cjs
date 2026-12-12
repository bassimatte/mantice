// Local dev only. No shared writes or remote play counts.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = 'http://127.0.0.1:' + (process.env.MANTICE_TEST_PORT || 8913);

async function verify() {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM || '/usr/bin/chromium'});
  try {
    const page = await browser.newPage({viewport: {width: 1440, height: 950}});
    const errors = [], streams = [], segments = [];
    let configs = 0, counts = 0;
    const rate = Number(process.env.MANTICE_TEST_RATE || 44100);
    await page.addInitScript(sampleRate => {
      window.AudioContext = class extends window.AudioContext {
        constructor(options) { super({...options, sampleRate}); }
      };
    }, rate);
    page.on('pageerror', e => { errors.push(e.message); console.log(e.message); });
    page.on('console', m => { if (m.text().includes('Browser Audio')) console.log(m.text()); });
    page.on('websocket', ws => streams.push(ws.url()));
    page.on('request', r => {
      if (r.url().endsWith('/api/browser-audio/config')) configs++;
      if (r.url().endsWith('/api/preview-segment')) segments.push(r.url());
    });
    const post = async (path, data) => (await page.request.post(root + '/api/' + path, {data})).json();
    const saved = path.resolve(__dirname, 'shared/Aeolian_Resonance_20260528_9884aa.yaml');
    const yaml = fs.readFileSync(saved, 'utf8');
    const fixture = await post('preset/load-yaml', {yaml});
    assert.ok(fixture.ok);
    await page.route(url => url.origin !== root, route => route.abort());
    await page.route('**/api/load-shared?*', route => route.fulfill({json: fixture}));
    await page.route('**/api/gallery/play', route => route.fulfill({json: {ok: true, plays: ++counts}}));
    await page.goto(root);
    await page.waitForFunction(() => currentParams && browserPreset);
    await page.locator('#btn-settings').click();
    await page.locator('#playback-engine').selectOption('browser');
    await page.locator('#btn-settings').click();
    async function signal(label, audition = false) {
      await page.waitForFunction(({audition, rate}) => {
        const session = audition ? galleryAudition : browserSession;
        if (!(audition ? session?.source : session?.started) || session.context.sampleRate !== rate) return false;
        const {meter, meterData} = monitorOutputsByContext.get(session.context);
        meter.getFloatTimeDomainData(meterData);
        return meterData.every(Number.isFinite) && meterData.some(x => Math.abs(x) > 1e-6);
      }, {audition, rate}, {timeout: 12000});
      assert.equal(streams.length + segments.length, 0);
      console.log(label, rate, 'Hz');
    }
    await page.locator('#import-preset-input').setInputFiles({
      name: 'custom.yaml', mimeType: 'application/yaml', buffer: Buffer.from(yaml),
    });
    await signal('YAML import');
    assert.ok(await page.evaluate(() => browserPreset.custom && !eligibleBrowserStandardExport()));
    await page.evaluate(() => {
      currentParams.layers[0].root *= 1.05;
      liveReload();
    });
    await page.waitForFunction(() => browserSession?.voice.key !== '[]' && browserSession?.started);
    await page.evaluate(() => { stopAudio(); return doPreview({seed: 333}); });
    await signal('Edited replay');
    assert.equal(configs, 1);
    await page.route('**/api/save-preset', route => route.fulfill({json: {ok: true}}));
    await page.evaluate(() => doSaveAs());
    await page.locator('#saveas-name').fill('Browser fixture');
    await page.locator('#saveas-confirm').click();
    await page.waitForFunction(() => currentPresetPath?.endsWith('/Browser fixture.yaml'));
    await page.evaluate(() => {
      currentParams.layers[0].root *= 1.1;
      liveReload();
    });
    await page.waitForFunction(() => browserSession?.voice.key === currentBrowserPlan(collectParams())?.key);
    await signal('Edit after mocked Save As');
    await page.evaluate(async file => { stopAudio(); await loadPreset(file, null, {track: false}); await doPreview(); }, saved);
    await signal('Saved file');
    assert.ok(await page.evaluate(() => browserPreset.custom && !browserPreset.id));
    await page.evaluate(async () => {
      stopAudio();
      window.location.hash = 'shared=fixture';
      await loadPresetList();
      await doPreview();
    });
    await signal('Shared link');
    assert.equal(await page.evaluate(() => currentSharedId), 'fixture');
    await page.evaluate(async () => { stopAudio(); await loadCommunityPreset('fixture'); await doPreview(); });
    await signal('Community load');
    await page.evaluate(() => auditionGalleryPreset({id: 'fixture', previewSeconds: 1}));
    await signal('Gallery audition', true);
    await page.waitForFunction(() => !galleryAudition, null, {timeout: 4000});
    assert.equal(counts, 1);
    await page.evaluate(async () => { await loadGalleryPreset({id: 'fixture'}); await doPreview(); });
    await signal('Gallery load');
    await page.evaluate(() => stopAudio());
    await page.route('**/api/generate', route => route.continue({
      postData: JSON.stringify({...route.request().postDataJSON(), seed: 12345678}),
    }));
    for (const kind of ['fm', 'subtractive', 'granular', 'wavetable', 'massive']) {
      await page.evaluate(async kind => {
        selectedMood = kind === 'massive' ? 'massive' : 'dark';
        for (const type of ['fm', 'subtractive', 'granular', 'wavetable']) {
          $('gen-type-' + type).checked = kind === 'massive' || type === kind;
        }
        await doGenerate();
      }, kind);
      if (kind === 'massive') {
        for (let i = 0; i < 3; i++) {
          await page.evaluate(i => auditionGalleryPreset(generationCandidates[i]), i);
          await signal('Candidate ' + i, true);
          await page.evaluate(() => stopGalleryAudition());
        }
        await page.evaluate(() => chooseGenerationCandidate(1));
      }
      await signal(kind);
      if (kind === 'massive') assert.equal(await page.evaluate(() => currentSeed), 12345678);
      await page.evaluate(() => stopAudio());
    }
    await page.evaluate(() => loadHistoryEntry(generationHistory[0].id));
    await signal('History');
    await page.evaluate(() => stopAudio());
    assert.equal(counts, 1);
    // Cancel a loading audition, then replay identical parameters without another request.
    const pending = page.waitForRequest('**/api/browser-audio/config');
    await page.route('**/api/browser-audio/config', async route => {
      await new Promise(resolve => setTimeout(resolve, 300));
      await route.continue();
    }, {times: 1});
    const candidate = {id: 'cancel', isCandidate: true, params: {...fixture.params, name: 'Cancel test'}};
    const audition = page.evaluate(p => auditionGalleryPreset(p), candidate);
    await pending;
    await page.evaluate(() => stopGalleryAudition());
    await audition;
    assert.ok(await page.evaluate(() => !galleryAudition));
    const before = configs;
    await page.evaluate(p => auditionGalleryPreset(p), candidate);
    await signal('Replay after cancellation', true);
    assert.equal(configs, before);
    await page.evaluate(() => stopGalleryAudition());
    for (const change of [{ratios: []}, {voices: 9999}, {type: 'granular', density: 0},
      {type: 'granular', source: '../missing.ogg'}, {type: 'wavetable', wavetable_source: 'missing.wav'}]) {
      const params = structuredClone(fixture.params);
      Object.assign(params.layers[0], change);
      assert.equal((await post('browser-audio/config', params)).ok, false);
    }
    const bad = structuredClone(fixture.params);
    bad.layers[0].phaser_wet = 0.6;
    assert.equal((await post('browser-audio/config', bad)).ok, false);
    await page.evaluate(params => auditionGalleryPreset({
      id: 'fallback', params, isCandidate: true, previewSeconds: 5,
    }), bad);
    assert.ok(await page.evaluate(() => galleryAudition?.token));
    await page.evaluate(() => stopGalleryAudition());
    assert.equal(segments.length, 1);
    await page.evaluate(async params => {
      await loadGalleryPreset({id: 'unsupported', params});
      await doPreview({seed: 234});
    }, bad);
    await page.waitForFunction(() => $('playback-engine').value === 'python' && isStreaming);
    assert.equal(streams.length, 1);
    await page.evaluate(() => stopAudio());
    assert.deepEqual(errors, []);
    console.log('Unsupported preset fell back to Python');
  } finally { await browser.close(); }
}
verify().catch(e => { console.error(e); process.exitCode = 1; });
