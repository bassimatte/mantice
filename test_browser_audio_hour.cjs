// Optional long-running integration test. Needs space for a 317,520,044 byte download.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const root = 'http://127.0.0.1:' + (process.env.MANTICE_TEST_PORT || 8913);

async function verify() {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM || '/usr/bin/chromium'});
  try {
    const page = await browser.newPage();
    let renders = 0;
    await page.route(url => url.origin !== root, route => route.abort());
    await page.route('**/api/render', route => {
      renders++;
      return route.abort();
    });
    await page.goto(root);
    await page.waitForFunction(() => browserPreset && currentParams);
    await page.evaluate(async () => {
      await loadPreset(allPresets.find(p => p.name === 'Simple Drone').path, null, {track: false});
      const params = collectParams();
      params.layers = [{...params.layers[0], voices: 1, harmonics: 1, ratios: [1], drift: 0}];
      params.saturation = 0;
      params.reverb.enabled = false;
      await loadGalleryPreset({id: 'hour-fixture', params});
      $('playback-engine').value = 'browser';
      $('duration').value = 3600;
    });
    const downloaded = page.waitForEvent("download", {timeout: 900000});
    const timer = setInterval(async () => {
      const status = await page.locator('#status').textContent().catch(() => '');
      if (status) console.log(status);
    }, 15000);
    try { await page.evaluate(() => doRender()); } finally { clearInterval(timer); }
    assert.equal(renders, 0);
    const file = await downloaded;
    const path = await file.path();
    const length = 44 + 3600 * 22050 * 4;
    assert.equal((await fs.stat(path)).size, length);
    const handle = await fs.open(path);
    try {
      const data = Buffer.alloc(4096);
      await handle.read(data, 0, 44, 0);
      assert.equal(data.readUInt32LE(40), length - 44);
      for (const offset of [44, 44 + 1800 * 22050 * 4, length - data.length]) {
        assert.equal((await handle.read(data, 0, data.length, offset)).bytesRead, data.length);
        assert.ok(data.some(Boolean));
      }
    } finally { await handle.close(); }
    await file.delete();
    console.log('One hour passed', length, 'bytes');
  } finally { await browser.close(); }
}
verify().catch(e => { console.error(e); process.exitCode = 1; });
