// Run against dev FastAPI or a Pages build. Block telemetry even on the live site.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const root = process.env.MANTICE_TEST_URL || 'http://127.0.0.1:8959/';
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
    await page.evaluate(() => {
      window.loadStudy = async name => loadPreset(allPresets.find(p => p.name === name).path, null, {track:false});
      window.gatePlay = () => {
        const resume = AudioContext.prototype.resume;
        AudioContext.prototype.resume = async function() {
          AudioContext.prototype.resume = resume;
          await Promise.all([resume.call(this), new Promise(resolve => window.releaseResume = resolve)]);
        };
        return doPreview({seed:321});
      };
    });
    const check = async label => {
      await page.waitForFunction(() => !browserSession || browserSession.started, null, {timeout:30000});
      const result = await page.evaluate(() => ({
        status:$('status').textContent, started:!!browserSession?.started,
        seed:browserSession?.voice?.seed, name:currentParams.name,
        layers:browserSession?.preset.base.layers.length, expected:currentParams.layers.length,
      }));
      console.log(label, result);
      assert.ok(result.started, result.status);
      assert.equal(result.layers, result.expected);
      await page.evaluate(() => stopAudio());
      return result;
    };
    await page.evaluate(async () => {
      await loadStudy('Glacial Pressure');
      const first = gatePlay();
      await Promise.all([doPreview({seed:322}), doPreview({seed:323})]);
      releaseResume();
      await first;
    });
    assert.equal((await check('rapid Play')).seed, 323);
    await page.evaluate(async () => {
      const first = gatePlay();
      await loadStudy('Amber Horizon');
      releaseResume();
      await first;
    });
    assert.equal((await check('switch while starting')).name, 'Amber Horizon');
    await page.evaluate(async () => {
      await loadStudy('Glacial Pressure');
      const first = gatePlay();
      doAddLayer();
      releaseResume();
      await first;
    });
    assert.equal((await check('edit while starting')).seed, 321);
    for (const action of ['stop', 'invalid', 'changed']) {
      const result = await page.evaluate(async action => {
        await loadStudy('Glacial Pressure');
        const original = browserCustomConfig;
        let release, requests = 0;
        const waiting = new Promise(resolve => {
          browserCustomConfig = params => {
            requests++;
            resolve();
            return new Promise(done => {
              release = () => done(action === 'invalid' ? null : structuredClone(browserPreset.live));
            });
          };
        });
        try {
          const first = gatePlay();
          doAddLayer();
          releaseResume();
          await Promise.race([waiting, first]);
          if (action === 'stop') stopAudio();
          if (action === 'changed') currentParams.layers.pop();
          release();
          await first;
          return {requests, stopped:!browserSession, status:$('status').textContent};
        } finally {
          browserCustomConfig = original;
          stopAudio();
        }
      }, action);
      console.log(action, result);
      assert.equal(result.requests, 1);
      assert.ok(result.stopped);
      if (action === 'invalid') assert.match(result.status, /Undo the last edit/);
      if (action === 'changed') assert.match(result.status, /Settings changed/);
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
