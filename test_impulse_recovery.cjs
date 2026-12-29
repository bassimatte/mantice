// Local Pages, FastAPI or hosted dev. Never deliver telemetry.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const root = new URL(process.env.MANTICE_TEST_URL);
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/chromium'});
  try {
    const page = await browser.newPage({ignoreHTTPSErrors:!!process.env.MANTICE_TEST_HTTPS_PROXY});
    const errors = [];
    page.on('pageerror', error => errors.push(error.name));
    let mode, requests = 0;
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== root.origin) return route.abort();
      if (mode && url.pathname.includes('/impulse/')) {
        requests++;
        if (mode === 'offline' || (mode === 'once' && requests === 1)) return route.abort('failed');
        if (mode === 'missing') return route.fulfill({status:404,body:''});
        if (mode === 'busy' && requests === 1) return route.fulfill({status:503,body:''});
      }
      return route.continue();
    });
    await page.addInitScript(() => {
      window.AudioContext = class extends window.AudioContext {
        constructor(opts) { super({...opts,sampleRate:48000}); }
      };
      window.rejections = [];
      window.addEventListener('unhandledrejection', event => rejections.push(event.reason.name));
    });
    await page.goto(root.href);
    await page.waitForFunction(() => currentParams && allPresets.length && dspVariants.length);
    const signal = () => page.waitForFunction(() => {
      const ctx = browserSession?.context;
      if (!browserSession?.started || ctx.sampleRate !== 48000) return false;
      const {meter,meterData} = monitorOutputsByContext.get(ctx);
      meter.getFloatTimeDomainData(meterData);
      return meterData.every(Number.isFinite) && meterData.some(n => Math.abs(n)>1e-6);
    });
    await page.evaluate(async () => {
      window.reports = [];
      errorMonitor.report = (kind,e,reason,operation) => reports.push([kind,e?.name,e?.audioStage,reason,operation]);
      window.startPreset = async name => {
        await loadPreset(allPresets.find(p => p.name === name).path,null,{track:false});
        await doPreview({seed:321});
      };
      await startPreset('Tension Rising');
    });
    await signal();
    const change = async (space, failure) => {
      mode = failure;
      requests = 0;
      await page.evaluate(space => {
        window.previous = browserSession.voice.key;
        reports.length = 0;
        setToggle('reverb-toggle',true);
        $('reverb-space').value = space;
        $('reverb-space').dispatchEvent(new Event('change'));
        liveReload();
      },space);
      await page.waitForFunction(() => reports.length || browserSession.voice.key !== previous);
      await signal();
      return [requests,...await page.evaluate(() => [browserSession.voice.key !== previous,reports])];
    };
    assert.deepEqual(await change('plate','once'),[2,true,[]]);
    assert.deepEqual(await change('hall','busy'),[2,true,[]]);
    assert.deepEqual(await change('cave','missing'),[1,false,[['playback','Error','impulse_fetch','voice','edit']]]);
    assert.deepEqual(await change('cave','offline'),[2,false,[['playback','TypeError','impulse_fetch','voice','edit']]]);
    assert.deepEqual(await change('cave','ok'),[1,true,[]]);
    console.log('Two transient failures recovered, 404 and offline kept prior audio, manual retry passed');
    await page.evaluate(() => {
      const read = Response.prototype.arrayBuffer;
      Response.prototype.arrayBuffer = function() {
        if (this.url.includes('/impulse/')) return Promise.reject(new TypeError('interrupted body'));
        return read.call(this);
      };
      window.restoreRead = () => { Response.prototype.arrayBuffer = read; };
    });
    assert.deepEqual(await change('plate','ok'),[2,false,[['playback','TypeError','impulse_read','voice','edit']]]);
    await page.evaluate(() => restoreRead());
    mode = 'offline';
    requests = 0;
    const failed = page.waitForEvent('requestfailed', r => r.url().includes('/impulse/'));
    await page.evaluate(() => {
      reports.length = 0;
      $('reverb-space').value = 'hall';
      $('reverb-space').dispatchEvent(new Event('change'));
      liveReload();
    });
    await failed;
    await page.evaluate(() => stopAudio());
    await page.waitForTimeout(350);
    assert.equal(requests,1);
    assert.deepEqual(await page.evaluate(() => [browserSession,reports]),[null,[]]);
    mode = null;
    await page.evaluate(async () => {
      stopAudio();
      analyticsIsConfigured = () => true;
      window.umami = {track: name => name.endsWith('audio_started') ? Promise.reject(new TypeError('synthetic')) : undefined};
      await startPreset('Amber Horizon');
    });
    await signal();
    await page.waitForTimeout(250);
    await page.evaluate(async () => {
      window.umami.track = () => { throw new TypeError('blocked'); };
      await doPreview({seed:322});
    });
    await signal();
    await page.evaluate(() => stopAudio());
    assert.deepEqual(await page.evaluate(() => [rejections,reports]),[[],[]]);
    assert.deepEqual(errors,[]);
    console.log('Stop cancelled retry and analytics failures stayed isolated at 48 kHz');
  } finally { await browser.close(); }
})().catch(error => {console.error(error);process.exitCode=1;});
