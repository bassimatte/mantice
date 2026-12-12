// Run against local FastAPI with GITHUB_BRANCH=dev.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const root = 'http://127.0.0.1:' + (process.env.MANTICE_TEST_PORT || 8913);

async function verify() {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM || '/usr/bin/chromium'});
  try {
    const page = await browser.newPage({viewport: {width: 1440, height: 950}});
    const errors = [];
    let streams = 0;
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', msg => { if (msg.text().includes('Browser Audio')) console.log(msg.text()); });
    page.on('websocket', ws => { if (ws.url().endsWith('/ws/preview')) streams++; });
    await page.route(url => url.origin !== root, route => route.abort());
    const rate = Number(process.env.MANTICE_TEST_RATE);
    if (rate) {
      await page.addInitScript(sampleRate => {
        window.AudioContext = class extends window.AudioContext {
          constructor(options) { super({...options, sampleRate}); }
        };
      }, rate);
    }
    await page.goto(root);
    await page.locator('#btn-settings').click();
    await page.locator('#playback-engine').selectOption('browser');
    await page.locator('#btn-settings').click();
    const presets = (await (await page.request.get(root + '/api/presets')).json()).filter(p => p.source === 'official');
    assert.ok(presets.length >= 70);
    for (const p of presets) {
      const result = await page.evaluate(async path => {
        await loadPreset(path, null, {track: false});
        if (!eligibleBrowserPreset()) return 'ineligible';
        if (!browserPreset.id && eligibleBrowserStandardExport(collectParams())) return 'unexpected export';
        await doPreview({seed: 42});
        const context = browserSession?.context;
        if (!context) return 'startup failed';
        const meter = monitorOutputsByContext.get(context).meter;
        const data = new Float32Array(meter.fftSize);
        let peak = 0;
        for (let i = 0; i < 100 && browserSession; i++) {
          await new Promise(resolve => setTimeout(resolve, 25));
          meter.getFloatTimeDomainData(data);
          peak = Math.max(peak, ...data.map(Math.abs));
          if (i >= 7 && browserSession?.started && isStreaming && peak > 1e-6) break;
        }
        const ok = browserSession?.started && isStreaming && currentSeed === 42 && Number.isFinite(peak) && peak > 1e-6;
        if (ok) {
          const voice = browserSession.voice;
          const initial = voice.key;
          currentParams.layers[0].root *= 1.05;
          liveReload();
          for (let i = 0; i < 160 && browserSession && voice.key === initial; i++) {
            await new Promise(resolve => setTimeout(resolve, 25));
          }
          if (voice.key === initial || browserSession?.context !== context || voice.seed !== 42) return 'edit failed';
          await new Promise(resolve => setTimeout(resolve, 150));
          meter.getFloatTimeDomainData(data);
          if (!data.every(Number.isFinite) || !data.some(x => Math.abs(x) > 1e-7)) return 'silent edit';
        }
        stopAudio();
        for (let i = 0; i < 50 && context.state !== 'closed'; i++) {
          await new Promise(resolve => setTimeout(resolve, 10));
        }
        if (context.state !== 'closed') return 'context leaked';
        return ok && !browserSession ? {peak, rate: context.sampleRate} : 'no signal';
      }, p.path);
      console.log(p.name, result);
      assert.equal(typeof result, 'object', p.name + ' ' + result);
      if (rate) assert.equal(result.rate, rate);
      assert.equal(streams, 0);
    }
    console.log(presets.length, 'passed, preview sockets', streams);
    const edit = presets.find(p => p.name === 'Abyssal Dread');
    await page.evaluate(path => loadPreset(path, null, {track: false}), edit.path);
    await page.evaluate(() => doPreview({seed: 719}));
    await page.waitForFunction(() => browserSession?.started);
    const previous = await page.evaluateHandle(() => browserSession.context);
    const socket = page.waitForEvent('websocket', ws => ws.url().endsWith('/ws/preview'));
    await page.evaluate(() => {
      if (!browserPreset.live) throw new Error('Expected catalog preset');
      currentParams.layers[0].phaser_wet = 0.4;
      liveReload();
    });
    await socket;
    await page.waitForFunction(c => c.state === 'closed' && !browserSession, previous);
    assert.equal(await page.evaluate(() => currentSeed), 719);
    assert.equal(await page.locator('#playback-engine').inputValue(), 'python');
    await page.evaluate(() => stopAudio());
    assert.equal(streams, 1);
    assert.deepEqual(errors, []);
    console.log('Unsupported phaser edit fell back to Python');
  } finally { await browser.close(); }
}
verify().catch(error => { console.error(error); process.exitCode = 1; });
