// Static build only. Exercise the real preset worker, including a failed first boot.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const root = process.env.MANTICE_TEST_URL || 'http://127.0.0.1:8966/mantice/';
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/chromium'});
  try {
    const page = await browser.newPage({ignoreHTTPSErrors:!!process.env.MANTICE_TEST_HTTPS_PROXY});
    await page.route(/sentry|umami/, route => route.abort());
    let boots = 0;
    await page.route('**/pyodide/pyodide.mjs', route => ++boots === 1 ? route.abort() : route.continue());
    await page.goto(root);
    await page.waitForFunction(() => currentParams && allPresets.length && dspVariants.length);
    const results = await page.evaluate(async () => {
      const bad = [], names = [];
      let cases = 0;
      for (const entry of allPresets.filter(p=>p.source === 'official')) {
        const data = await api('/api/preset/load?path=' + encodeURIComponent(entry.path));
        if (!data.params.layers.every(l => l.type === 'fm')) continue;
        await loadPreset(entry.path, null, {track:false});
        const base = collectParams();
        names.push(entry.name);
        for (const change of ['base','min','max','copy','add','tune']) {
          const p = structuredClone(base);
          const layer = p.layers[0];
          if (change === 'min') Object.assign(layer,{root:1, voices:1, fm_index:0});
          if (change === 'max') Object.assign(layer,{root:20000, voices:64, fm_index:20});
          if (change === 'copy') p.layers.push(structuredClone(layer));
          if (change === 'add') p.layers.push({type:'fm', voices:4, root:110});
          if (change === 'tune') layer.root = 110;
          cases++;
          const diagnostic = {};
          if (!await browserCustomConfig(p, diagnostic)) bad.push([entry.name,change,diagnostic.reason]);
        }
      }
      return {presets:names.length,cases,bad};
    });
    console.log({boots,...results});
    assert.equal(boots,2);
    assert.ok(results.presets >= 41);
    assert.deepEqual(results.bad, []);
    // Advance only the worker watchdog and deliver a delayed error from the old instance.
    const timeout = await page.evaluate(async () => {
      const client = await import('./browser-audio/pages-preset-client.mjs?watchdog');
      const originalWorker = window.Worker, delay = window.setTimeout;
      const workers = [];
      let expire;
      try {
        window.Worker = class {
          constructor() { workers.push(this); }
          terminate() { this.closed = true; }
          postMessage({id}) { this.id = id; }
        };
        window.setTimeout = (fn, ms, ...args) => {
          if (ms !== 45000) return delay(fn, ms, ...args);
          expire = fn;
        };
        const first = client.requestPreset('/api/browser-audio/config', '{}');
        expire();
        const result = await first;
        const next = client.requestPreset('/api/browser-audio/config', '{}');
        workers[0].onerror();
        workers[1].onmessage({data:{id:workers[1].id,result:{ok:true}}});
        return [result.reason, workers[0].closed, (await next).ok];
      } finally { window.Worker = originalWorker; window.setTimeout = delay; }
    });
    assert.deepEqual(timeout, ['config_timeout', true, true]);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
