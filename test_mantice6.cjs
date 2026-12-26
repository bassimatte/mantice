// Run on FastAPI or Pages. Never submit synthetic errors to Sentry.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const root = process.env.MANTICE_TEST_URL || 'http://127.0.0.1:8965/';
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/chromium'});
  try {
    const page = await browser.newPage({ignoreHTTPSErrors:!!process.env.MANTICE_TEST_HTTPS_PROXY});
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route(/sentry|umami/, route => route.abort());
    await page.addInitScript(() => {
      window.AudioContext = class extends window.AudioContext {
        constructor(options) { super({...options, sampleRate:48000}); }
      };
    });
    await page.goto(root);
    await page.waitForFunction(() => currentParams && allPresets.length && dspVariants.length);
    const signal = async layers => page.waitForFunction(count => {
      if (!browserSession?.started || browserSession.voice.seed !== 321 ||
          browserSession.preset.base.layers.length !== count) return false;
      const {meter, meterData} = monitorOutputsByContext.get(browserSession.context);
      meter.getFloatTimeDomainData(meterData);
      return meterData.every(Number.isFinite) && meterData.some(x => Math.abs(x) > 1e-6);
    }, layers, {timeout:15000});
    await page.evaluate(async () => {
      window.loadStudy = name => loadPreset(allPresets.find(p => p.name === name).path, null, {track:false});
      await loadStudy('Deep Orbit');
      doCopyLayer();
      await loadStudy('Om');
      if (activeLayerIdx !== 0) throw Error('Stale layer selection');
      await doPreview({seed:321});
    });
    await signal(1);
    const result = await page.evaluate(async () => {
      const session = browserSession;
      const reports = [];
      const report = errorMonitor.report;
      errorMonitor.report = (kind, error, reason, operation) => reports.push([reason, operation]);
      const original = api;
      let requests = 0, failure;
      api = (path,...args) => {
        if (path !== '/api/browser-audio/config') return original(path,...args);
        requests++;
        if (failure === 'once' && requests > 1) return original(path,...args);
        return Promise.resolve({ok:false, reason:failure === 'once' ? 'worker_start' : failure});
      };
      try {
        doCopyLayer();
        const results = [];
        for (failure of ['invalid','worker_start','worker_runtime','config_timeout','config_network','once']) {
          requests = 0;
          await liveReload();
          const {meter, meterData} = monitorOutputsByContext.get(session.context);
          meter.getFloatTimeDomainData(meterData);
          results.push([requests, browserSession === session && meterData.some(x => Math.abs(x) > 1e-6), $('status').textContent]);
        }
        return {results, reports};
      } finally { api = original; errorMonitor.report = report; }
    });
    console.log(result);
    assert.deepEqual(result.results.map(r=>r[0]), [1,2,2,2,2,2]);
    assert.ok(result.results.every(r=>r[1]));
    assert.ok(result.results.slice(0,5).every(r=>r[2].includes('Previous sound')));
    assert.deepEqual(result.reports, ['config','worker_start','worker_runtime','config_timeout','config_network']
      .map(reason=>[reason,'layer_count']));
    await signal(2);
    await page.evaluate(async () => {
      doAddLayer();
      const original = api;
      let release;
      api = () => new Promise(resolve => { release = resolve; });
      const pending = liveReload();
      stopAudio();
      release({ok:true,browser_live:browserPreset.live});
      await pending;
      api = original;
      if (browserSession || browserPreset.base.layers.length !== 2) throw Error('Stopped edit committed');
    });
    assert.deepEqual(errors, []);
    console.log('FM edit, retained audio, retry, cancellation and diagnostics passed');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
