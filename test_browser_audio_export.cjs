// Run with local FastAPI on port 8913 and Playwright installed.
// Optional argument: an empty temporary directory for independent WAV comparisons.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const root = 'http://127.0.0.1:' + (process.env.MANTICE_TEST_PORT || 8913);
// Original Chromium pilot WAVs, before integration into the main interface.
const references = {
  'Simple Drone': '3fdf4cb6fdacbafcc359bbfb23a2a4c2cb2cc1a17973554e325b6363b40a6207',
  'Glacial Pressure': 'f58c657281a582f0b7768ad5115d89c087737855b9b2210850b1835e3c14bff3',
  'Tremor Cartography': '8e4e80c8ff18077b84a6aecdfb32294aa75424f51a9f27d658108dc901158fb0',
  'Grain Cloud': 'da5c8720b64755be860f9b39646e9006e8fabfb15a897ce5461ca139a5e58a43',
  'Breathing Cathedral': '4acac13948628b5dcb0ba9c493b7a51ba476b9924e15c08dca26a1e016f11a1b',
};

async function verify() {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' });
  try {
    const page = await browser.newPage();
    const errors = [];
    let renders = 0;
    page.on('pageerror', e => errors.push(e.message));
    await page.route(url => url.origin !== root, route => route.abort());
    await page.route('**/api/render', route => {
      renders++;
      return route.fulfill({ status: 503, json: { error: 'test fallback' } });
    });
    await page.goto(root);
    await page.waitForFunction(() => currentParams && allPresets.length);
    for (const [name, hash] of Object.entries(references)) {
      await page.locator('.preset-item[data-path]').filter({ hasText: new RegExp('^' + name + '$') }).click();
      await page.waitForFunction(n => currentParams?.name === n && browserPreset, name);
      await page.locator('#btn-files').click();
      await page.locator('#duration').fill('30');
      for (const pass of ['first', 'repeat']) {
        const [download] = await Promise.all([
          page.waitForEvent('download', { timeout: 60000 }),
          page.evaluate(() => doRender()),
        ]);
        assert.equal(renders, 0);
        const bytes = await readFile(await download.path());
        assert.equal(bytes.length, 2646044);
        assert.equal(createHash('sha256').update(bytes).digest('hex'), hash, name);
        if (process.argv[2]) await download.saveAs(join(process.argv[2], name + '-' + pass + '.wav'));
      }
      console.log(name, 'matched both times');
      if (name === 'Simple Drone') {
        const [file] = await Promise.all([
          page.waitForEvent('download', {timeout:60000}),
          page.evaluate(() => { $('format').value = 'flac'; return doRender(); }),
        ]);
        const pcm = require('node:child_process').execFileSync('ffmpeg', [
          '-v','error','-i',await file.path(),'-f','s16le','-',
        ], {maxBuffer:3000000});
        const header = await page.evaluate(async () => {
          $('format').value = 'wav';
          const {wavHeader} = await import('./browser-audio/simple-drone.mjs');
          return [...new Uint8Array(wavHeader(22050 * 30, 22050))];
        });
        assert.equal(createHash('sha256').update(Buffer.from(header)).update(pcm).digest('hex'), hash);
      }
    }
    const journey = await page.evaluate(async () => {
      const { renderBrowserJourneyWav } = await import('/browser-audio/playback.mjs');
      const wav = await renderBrowserJourneyWav(['tremor-cartography', 'grain-cloud']
        .map(presetId => ({ presetId, hold_s: 2, morph_s: 0 })));
      const pcm = new Int16Array(wav, 44);
      return [pcm.length, pcm.slice(0, 88200).some(Boolean), pcm.slice(88200).some(Boolean)];
    });
    assert.deepEqual(journey, [176400, true, true]);
    await page.route('**/api/browser-audio/impulse/*', route => route.abort());
    await page.reload();
    await page.waitForFunction(() => currentParams && allPresets.length);
    await page.locator('.preset-item[data-path]').filter({ hasText: /^Grain Cloud$/ }).click();
    await page.waitForFunction(() => currentParams?.name === 'Grain Cloud');
    await page.locator('#btn-files').click();
    await page.locator('#duration').fill('30');
    assert.ok(await page.evaluate(() => !!eligibleBrowserStandardExport()));
    await page.evaluate(() => doRender());
    assert.equal(renders, 0);
    assert.match(await page.textContent('#status'), /Export failed/);
    assert.deepEqual(errors, []);
    console.log('Journey and missing asset handling passed');
  } finally {
    await browser.close();
  }
}
verify().catch(error => { console.error(error); process.exitCode = 1; });
