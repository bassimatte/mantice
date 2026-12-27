const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const root = new URL(process.env.MANTICE_TEST_URL || 'http://127.0.0.1:8981/mantice/');

(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/chromium'});
  try {
    const page = await browser.newPage({ignoreHTTPSErrors:!!process.env.MANTICE_TEST_HTTPS_PROXY});
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', route => new URL(route.request().url()).origin === root.origin
      ? route.continue() : route.abort());
    await page.addInitScript(() => {
      window.AudioContext = class extends window.AudioContext {
        constructor(opts) { super({...opts, sampleRate:44100}); }
      };
      const decode = BaseAudioContext.prototype.decodeAudioData;
      window.rejectOgg = true;
      window.failures = 0;
      BaseAudioContext.prototype.decodeAudioData = function(bytes, ...args) {
        if (window.rejectOgg && new DataView(bytes).getUint32(0) === 0x4f676753) {
          window.failures++;
          // Give the native decoder a truncated Ogg stream to simulate codec rejection.
          bytes = bytes.slice(0, 12);
        }
        return decode.call(this, bytes, ...args);
      };
    });
    await page.goto(root.href);
    await page.waitForFunction(() => currentParams && allPresets.length && dspVariants.length);
    await page.evaluate(async () => {
      window.reports = [];
      errorMonitor.report = (kind,e,reason) => reports.push([kind,e?.name,e?.audioStage,reason,isStreaming]);
      window.pathFor = name => allPresets.find(p => p.name === name).path;
      window.journey = () => {
        currentJourney.steps = ['Simple Drone','Tidal Glass'].map((name,i) => ({
          presetPath:pathFor(name), holdMin:(i ? 1 : 4)/60, morphMin:0
        }));
        void doJourneyPreview();
      };
      await loadPreset(pathFor('Tension Rising'),null,{track:false});
      await doPreview({seed:321});
    });
    const audible = () => page.waitForFunction(() => {
      const ctx = browserSession?.context || streamingCtx;
      if (!ctx || !isStreaming || ctx.sampleRate !== 44100) return false;
      const {meter,meterData} = monitorOutputsByContext.get(ctx);
      meter.getFloatTimeDomainData(meterData);
      return meterData.every(Number.isFinite) && meterData.some(n => Math.abs(n)>1e-6);
    });
    await audible();
    assert.ok(await page.evaluate(() => failures > 0));
    // Delay the later step until the first step has run out of queued frames.
    let delayed = false;
    await page.route('**/pcm/bowed_glass.ogg.wav', async route => {
      delayed = true;
      await new Promise(resolve => setTimeout(resolve,4500));
      await route.continue();
    });
    await page.evaluate(() => journey());
    await audible();
    await page.waitForFunction(() => _currentMorphingStep === 1);
    await audible();
    await page.waitForFunction(() => $('status').textContent === 'Journey complete');
    assert.ok(delayed);
    assert.deepEqual(await page.evaluate(() => reports), []);
    console.log('Preset and delayed Journey recovered at 44100 Hz');
    for (let i=0; i<5; i++) {
      await page.evaluate(async () => {
        await doPreview({seed:321});
        journey();
      });
      await audible();
      await page.evaluate(() => { stopAudio(); void doPreview({seed:321}); });
      await audible();
      await page.evaluate(() => stopAudio());
    }
    assert.deepEqual(await page.evaluate(() => [reports,browserSession,journeyController,streamingCtx]), [[],null,null,null]);
    console.log('Five preview/Journey/preview cycles passed');
    await page.route('**/pcm/ice.ogg.wav', route => route.fulfill({status:503,body:''}));
    await page.evaluate(async () => {
      await loadPreset(pathFor('Ice Cathedral'),null,{track:false});
      await doPreview({seed:321});
    });
    await page.waitForFunction(() => reports.length);
    assert.deepEqual(await page.evaluate(() => reports), [['playback','Error','pcm_fetch','voice',false]]);
    await page.unroute('**/pcm/ice.ogg.wav');
    await page.evaluate(() => doPreview({seed:321}));
    await audible();
    await page.evaluate(() => stopAudio());
    assert.deepEqual(errors,[]);
    console.log('Failed fallback followed by successful manual retry');
  } finally { await browser.close(); }
})().catch(error => {console.error(error);process.exitCode=1;});
