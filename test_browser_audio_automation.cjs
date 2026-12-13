// Local dev API only. Exercise the same config, worker and worklet paths as the editor.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const root = 'http://127.0.0.1:' + (process.env.MANTICE_TEST_PORT || 8913);

async function verify() {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM || '/usr/bin/chromium'});
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'warning') console.log(m.text()); });
    page.on('websocket', ws => errors.push(ws.url()));
    await page.route(url => url.origin !== root, route => route.abort());
    await page.route(/\/api\/(render|preview)/, route => {
      errors.push(route.request().url());
      return route.abort();
    });
    await page.goto(root);
    await page.waitForFunction(() => currentParams && browserPreset);
    const keys = await page.evaluate(async () => {
      await loadPreset(allPresets.find(p => p.name === 'Simple Drone').path);
      return [...GLOBAL_AUTO_PARAMS, ...LAYER_AUTO_PARAMS].map(d => d.key);
    });
    assert.equal(keys.length, 16);
    for (const key of keys) {
      const delta = await page.evaluate(async key => {
        const {renderStandard} = await import('./browser-audio/export-client.mjs');
        const def = [...GLOBAL_AUTO_PARAMS, ...LAYER_AUTO_PARAMS].find(d => d.key === key);
        const p = collectParams();
        p.duration = 1.5;
        p.layers = [p.layers[0]];
        const layer = p.layers[0];
        Object.assign(layer, {type:'fm', band:'mid', root:330, filter_type:'lp',
          filter_cutoff:1200, filter_lfo_depth:0.9, chorus_mix:0.45, chorus_depth:0.005});
        if (key === 'detune_cents') layer.type = 'subtractive';
        if (key === 'granular_position') Object.assign(layer, {
          type:'granular', source:'singing_bowl.ogg', density:30, scatter:0,
        });
        Object.assign(p.reverb, {enabled:key.startsWith('reverb'), space:'hall', mix:0.6});
        Object.assign(p.binaural, {enabled:key === 'binaural_beat_hz', method:'carrier', carrier_amplitude:0.05});
        const target = GLOBAL_AUTO_PARAMS.includes(def) ? p : layer;
        async function render(end) {
          target.automation = {[key]:{enabled:true, breakpoints:[
            {t:0.1,value:def.min}, {t:0.8,value:end,shape:'scurve'},
          ]}};
          const config = await browserCustomConfig(p);
          if (!config) throw Error('Rejected ' + key);
          const blob = await renderStandard({config:structuredClone(config), mix:browserLayerMix(p)},
            41001, false, new AbortController().signal, () => {});
          return new Int16Array(await blob.arrayBuffer(), 44);
        }
        const baseline = await render(def.min);
        const moving = await render(def.max);
        return moving.reduce((sum, value, i) => sum + Math.abs(value - baseline[i]), 0);
      }, key);
      console.log(key, delta);
      assert.ok(delta > 0, key);
    }
    await page.evaluate(async () => {
      const curve = {enabled:true, mode:'random_walk', center:0.4, depth:0.25, speed:'med'};
      currentParams.automation = {shimmer_wet:curve, reverb_decay_trim:curve, reverb_mix:curve};
      setToggle('reverb-toggle', true);
      currentParams.layers[0].automation = {volume_db:{...curve, center:-10, depth:6}};
      await doPreview({seed:41001});
    });
    async function audible() {
      await page.waitForFunction(() => {
        if (!browserSession?.started) return false;
        const m = monitorOutputsByContext.get(browserSession.context);
        if (!m) return false;
        const {meter, meterData} = m;
        try { meter.getFloatTimeDomainData(meterData); } catch (e) { return false; }
        return meterData.every(Number.isFinite) && meterData.some(x => Math.abs(x) > 1e-12);
      }, null, {timeout:12000});
    }
    await audible();
    await page.evaluate(() => {
      currentParams.automation.master_air_db = {enabled:true, start:-5, end:6, shape:'exp'};
      liveReload();
    });
    await audible();
    await page.evaluate(async () => {
      stopAudio();
      for (const template of AUTO_TEMPLATES) {
        applyAutoTemplate(template);
        if (!await browserCustomConfig(collectParams())) throw Error(template.name);
      }
    });
    assert.deepEqual(errors, []);
    console.log('Live walks, edit and templates passed');
  } finally { await browser.close(); }
}
verify().catch(e => { console.error(e); process.exitCode = 1; });
