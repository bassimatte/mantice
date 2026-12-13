// Run against local FastAPI. Use Chromium URL blocking instead of page.route,
// which disables the browser HTTP cache and would invalidate replay measurements.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const root = 'http://127.0.0.1:' + (process.env.MANTICE_TEST_PORT || 8913);

async function verify() {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium'});
  try {
    const page = await browser.newPage();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setBlockedURLs', {urls:['https://*','wss://*']});
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('websocket', ws => errors.push(ws.url()));
    async function play(label) {
      const result = await page.evaluate(async () => {
        $('playback-engine').value = 'browser';
        $('seed-value').value = 41004;
        setToggle('seed-lock', true);
        currentJourney.loop = 'pingpong';
        currentJourney.steps = ['Simple Drone','Grain Cloud','Glacial Pressure'].map(name => ({
          presetPath:allPresets.find(p => p.source === 'official' && p.name === name).path,
          holdMin:20/60, morphMin:5/60,
        }));
        renderJourneyCard();
        performance.clearResourceTimings();
        let scheduled, audible;
        const start = AudioBufferSourceNode.prototype.start;
        AudioBufferSourceNode.prototype.start = function(when, ...args) {
          if (this.context === streamingCtx && scheduled === undefined) {
            scheduled = performance.now() - requested + 1000 * (when - streamingCtx.currentTime);
          }
          return start.call(this, when, ...args);
        };
        const requested = performance.now();
        try {
          void doPreview();
          while (performance.now() - requested < 10000) {
            await new Promise(resolve => setTimeout(resolve, 10));
            if (!isStreaming || !streamingCtx) continue;
            const {meter, meterData} = monitorOutputsByContext.get(streamingCtx);
            meter.getFloatTimeDomainData(meterData);
            if (meterData.some(x => Math.abs(x) > 1e-7)) {
              audible = performance.now() - requested;
              break;
            }
          }
          await new Promise(resolve => setTimeout(resolve, 1500));
          const assets = performance.getEntriesByType('resource')
            .filter(r => /\/(samples|api\/browser-audio\/impulse)\//.test(r.name));
          return {scheduled:Math.round(scheduled), audible:Math.round(audible),
            assets:assets.length, samples:assets.filter(r => r.name.includes('/samples/')).length,
            bytes:assets.reduce((sum,r) => sum + r.transferSize,0)};
        } finally {
          AudioBufferSourceNode.prototype.start = start;
          stopAudio();
        }
      });
      console.log(label, result);
      assert(result.scheduled > 0 && result.audible > 0);
      assert.deepEqual(errors, []);
      return result;
    }
    const load = async () => {
      await page.goto(root);
      await page.waitForFunction(() => browserPreset && currentParams);
      await page.waitForLoadState('networkidle');
    };
    await load();
    const cold = await play('cold');
    const warm = await play('replay');
    await load();
    const reload = await play('new page');
    assert(cold.bytes > 0);
    assert(cold.samples > 0);
    assert.equal(warm.samples, 0);
    assert.equal(warm.bytes, 0);
    assert(reload.assets > 0);
    assert.equal(reload.bytes, 0);
  } finally { await browser.close(); }
}
verify().catch(e => { console.error(e); process.exitCode = 1; });
