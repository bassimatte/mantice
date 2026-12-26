// Exercise the live edit path on both Pages and FastAPI without sending telemetry.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/chromium'});
  try {
    const page = await browser.newPage({ignoreHTTPSErrors:!!process.env.MANTICE_TEST_HTTPS_PROXY});
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route(/sentry|umami/, route => route.abort());
    if (process.env.MANTICE_TEST_RATE) await page.addInitScript(rate => {
      window.AudioContext = class extends window.AudioContext {
        constructor(options) { super({...options, sampleRate:rate}); }
      };
    }, Number(process.env.MANTICE_TEST_RATE));
    await page.goto(process.env.MANTICE_TEST_URL || 'http://127.0.0.1:8965/');
    await page.waitForFunction(() => currentParams && allPresets.length && dspVariants.length);
    await page.evaluate(async () => {
      await loadPreset(allPresets.find(p => p.name === 'Magnetic Sweep').path, null, {track:false});
      window.reports = [];
      errorMonitor.report = (kind, error, reason, operation, issue) => reports.push([kind,reason,operation,issue]);
      await doPreview({seed:321});
    });
    const signal = () => page.waitForFunction(() => {
      if (!browserSession?.started || browserSession.voice.seed !== 321) return false;
      const {meter, meterData} = monitorOutputsByContext.get(browserSession.context);
      meter.getFloatTimeDomainData(meterData);
      return meterData.every(Number.isFinite) && meterData.some(x => Math.abs(x) > 1e-6);
    });
    await signal();
    const settings = await page.evaluate(async () => {
      const edit = (key, value) => {
        const el = $('lp-' + key);
        el.value = value;
        el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input'));
      };
      edit('filter_type','lp');
      edit('filter_lfo_shape','random');
      edit('filter_lfo_rate',5);
      edit('filter_lfo_depth',1);
      await liveReload();
      const params = collectParams();
      const layer = params.layers[0];
      const live = await browserCustomConfig(params);
      return [layer.filter_lfo_shape, layer.filter_lfo_rate, layer.filter_lfo_depth, !!live];
    });
    assert.deepEqual(settings,['random',5,1,true]);
    await page.waitForFunction(() => browserSession?.voice.key === currentBrowserPlan(collectParams())?.key);
    await signal();
    assert.deepEqual(await page.evaluate(() => reports), []);
    await page.evaluate(async () => {
      currentParams.layers[0].phaser_wet = 1.4;
      await liveReload();
    });
    await page.waitForFunction(() => $('status').textContent.includes('Previous sound'));
    assert.deepEqual(await page.evaluate(() => reports),
      [['playback','config','edit',{field:'phaser_wet',rule:'range'}]]);
    await signal();
    console.log('Random at 5 Hz and invalid-edit recovery passed at', await page.evaluate(() => browserSession.context.sampleRate));
    await page.evaluate(() => stopAudio());
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
