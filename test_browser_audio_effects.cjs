// Run against a local dev server. The save round trip uses a temporary file only.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const {join} = require('node:path');
const {tmpdir} = require('node:os');
const {createHash} = require('node:crypto');
const root = 'http://127.0.0.1:' + (process.env.MANTICE_TEST_PORT || 8913);

async function verify() {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM || '/usr/bin/chromium'});
  const dir = await fs.mkdtemp(join(tmpdir(), 'mantice-effects-'));
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('websocket', ws => errors.push(ws.url()));
    await page.route(url => url.origin !== root, route => route.abort());
    await page.route(/\/api\/(render|preview)/, route => {
      errors.push(route.request().url());
      return route.abort();
    });
    await page.goto(root);
    await page.waitForFunction(() => browserPreset && currentParams);
    await page.evaluate(async () => {
      await loadPreset(allPresets.find(p => p.name === 'Simple Drone').path);
      $('duration').value = 5;
      $('seed-value').value = 314;
      setToggle('seed-lock', true);
      $('format').value = 'wav';
    });
    async function download() {
      const [file] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => doRender())]);
      const data = await fs.readFile(await file.path());
      assert.equal(data.length, 44 + 22050 * 5 * 4);
      return createHash('sha256').update(data).digest('hex');
    }
    const original = await download();
    const hashes = new Set([original]);
    for (const effect of ['shimmer', 'flanger', 'phaser', 'soft', 'hard', 'off']) {
      await page.evaluate(effect => {
        $('shimmer-wet').value = effect === 'shimmer' ? 0.6 : 0;
        $('flanger-wet').value = effect === 'flanger' ? 0.6 : 0;
        for (const layer of currentParams.layers) {
          layer.phaser_wet = effect === 'phaser' ? 0.6 : 0;
          layer.distortion_drive = ['soft', 'hard'].includes(effect) ? 5 : 0;
          layer.distortion_type = effect === 'hard' ? 'hard' : 'soft';
        }
      }, effect);
      const hash = await download();
      if (effect === 'off') assert.equal(hash, original);
      else assert.ok(!hashes.has(hash), effect + ' produced duplicate audio');
      hashes.add(hash);
    }
    await page.evaluate(() => doPreview({seed:314}));
    await page.waitForFunction(() => browserSession?.started);
    await page.evaluate(() => {
      Object.assign(currentParams.layers[0], {phaser_wet:0.6, distortion_drive:5});
      for (const id of ['flanger-wet', 'shimmer-wet']) {
        $(id).value = '0.5';
        $(id).dispatchEvent(new Event('change'));
      }
      liveReload();
    });
    await page.waitForFunction(() => {
      const plan = currentBrowserPlan(collectParams());
      return plan?.config?.preset.shimmer?.wet && plan.config.preset.flanger?.wet &&
        browserSession?.started && browserSession.voice.key === plan.key;
    });
    await page.waitForTimeout(1200);
    await page.waitForFunction(() => {
      const {meter, meterData} = monitorOutputsByContext.get(browserSession.context);
      meter.getFloatTimeDomainData(meterData);
      return meterData.every(Number.isFinite) && meterData.some(x => Math.abs(x) > 1e-5);
    }, null, {timeout:5000});
    const params = await page.evaluate(() => { stopAudio(); return collectParams(); });
    assert.notEqual(await download(), original);
    const post = async (path, data) => (await page.request.post(root + '/api/' + path, {data})).json();
    assert.ok((await post('browser-audio/config', params)).ok);
    for (const [target,key,value] of [['shimmer','feedback',1], ['flanger','depth',2],
      ['layer','distortion_drive',5.1], ['layer','phaser_stages',999], ['layer','distortion_type','invalid']]) {
      const bad = structuredClone(params);
      (target === 'layer' ? bad.layers[0] : bad[target])[key] = value;
      assert.equal((await post('browser-audio/config', bad)).ok, false);
    }
    const path = join(dir, 'roundtrip.yaml');
    assert.ok((await post('save-preset', {params, path, create_new:true})).ok);
    const {params:loaded} = await post('preset/load-yaml', {yaml:await fs.readFile(path,'utf8')});
    for (const key of ['shimmer','flanger']) assert.deepEqual(loaded[key], params[key]);
    for (const key of ['phaser_wet','distortion_drive']) assert.equal(loaded.layers[0][key], params.layers[0][key]);
    assert.deepEqual(errors, []);
    console.log('Combined effects passed live edit, WAV, validation and Save As');
  } finally {
    await browser.close();
    await fs.rm(dir, {recursive:true, force:true});
  }
}
verify().catch(e => { console.error(e); process.exitCode = 1; });
