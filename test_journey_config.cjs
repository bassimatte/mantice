// Real worker and editor, with external reporting blocked.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const root = new URL(process.env.MANTICE_TEST_URL || 'http://127.0.0.1:8991/mantice/');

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
        constructor(opts) { super({...opts, sampleRate:48000}); }
      };
    });
    await page.goto(root.href);
    await page.waitForFunction(() => currentParams && allPresets.length && dspVariants.length);
    await page.evaluate(() => {
      window.reports = [];
      errorMonitor.report = (kind,e) => reports.push([kind,e.audioStage,e.stepNumber,e.validation?.field]);
      window.makeStep = async (name, template) => {
        const path = allPresets.find(p => p.name === name).path;
        const data = await api('/api/preset/load?path='+encodeURIComponent(path));
        currentJourney = {loop:'none',steps:[{presetPath:path,presetName:name,holdMin:2/60,
          morphMin:0,presetParams:data.params}]};
        _autoCtx = 0;
        applyAutoTemplate(AUTO_TEMPLATES.find(t => t.name === template));
      };
    });
    const play = async () => {
      await page.evaluate(() => { void doJourneyPreview(); });
      await page.waitForFunction(() => {
        if (reports.length) throw Error(JSON.stringify(reports));
        if (!isStreaming || streamingCtx?.sampleRate !== 48000) return false;
        const {meter,meterData} = monitorOutputsByContext.get(streamingCtx);
        meter.getFloatTimeDomainData(meterData);
        return meterData.every(Number.isFinite) && meterData.some(n => Math.abs(n)>1e-6);
      },null,{timeout:60000});
      await page.evaluate(() => stopAudio());
    };
    for (const name of await page.evaluate(() => MORPH_TEMPLATES.map(t => t.name))) {
      const valid = await page.evaluate(async name => {
        currentJourney = {steps:[],loop:'none'};
        await applyMorphTemplate(MORPH_TEMPLATES.find(t => t.name === name));
        return currentJourney.steps.length >= 2 && currentJourney.steps.every(s =>
          allPresets.some(p => p.source === 'official' && p.path === s.presetPath));
      },name);
      assert.ok(valid,name);
      await play();
      console.log(name, 'played at 48 kHz');
    }
    for (const [name,template] of [['Simple Drone','Sunrise'],['Deep Orbit','Arc'],['Simple Drone','Journey']]) {
      await page.evaluate(([n,t]) => makeStep(n,t),[name,template]);
      await play();
      console.log(name,template,'passed');
    }
    const result = await page.evaluate(async () => {
      const payload = _journeyPayload(false);
      payload.format = 'wav';
      const blob = await browserJourney(payload,new AbortController(),null,null,{progress(){}});
      return [await blob.slice(0,4).text(),blob.size];
    });
    assert.equal(result[0],'RIFF');
    assert.ok(result[1] > 44);
    const race = await page.evaluate(async () => {
      renderJourneyCard();
      const original = api;
      const select = document.querySelector('.journey-preset-select');
      const path = name => allPresets.find(p => p.name === name).path;
      let release;
      try {
        api = (url,...args) => url.endsWith(encodeURIComponent(path('Deep Orbit')))
          ? new Promise(resolve => { release = () => resolve({ok:true,params:{stale:true}}); })
          : original(url,...args);
        select.value = path('Deep Orbit');
        const slow = select.onchange();
        select.value = path('Om');
        await select.onchange();
        release();
        await slow;
        const step = currentJourney.steps[0];
        return step.presetPath === path('Om') && step.presetParams.layers.length === 1;
      } finally { api = original; }
    });
    assert.ok(race);
    const rejected = await page.evaluate(async () => {
      const original = api;
      let attempts = 0;
      const step = currentJourney.steps[0];
      step.presetParams = null;
      api = (path,...args) => path.startsWith('/api/preset/load?') && ++attempts === 1
        ? Promise.resolve({ok:false}) : original(path,...args);
      await doJourneyPreview();
      api = original;
      if (attempts !== 2 || reports.length || $('status').textContent !== 'Journey complete') throw Error('retry');
      await makeStep('Deep Orbit','Arc');
      currentJourney.steps[0].presetParams.automation.master_output_db.breakpoints[0].value = 500;
      await doJourneyPreview();
      return [reports,$('status').textContent];
    });
    assert.deepEqual(rejected[0],[['journey-playback','journey_config',1,'master_output_db']]);
    assert.match(rejected[1],/Step 1.*master output db/);
    const missing = await page.evaluate(async () => {
      reports.length = 0;
      const original = api;
      let attempts = 0;
      currentJourney.steps[0].presetParams = null;
      api = (path,...args) => {
        if (!path.startsWith('/api/preset/load?')) return original(path,...args);
        attempts++;
        return Promise.resolve({ok:false});
      };
      try {
        await doJourneyPreview();
        return [attempts,reports[0].slice(0,3),$('status').textContent];
      } finally { api = original; }
    });
    assert.equal(missing[0],2);
    assert.deepEqual(missing[1],['journey-playback','journey_preset',1]);
    assert.match(missing[2],/Step 1.*load the preset/);
    assert.deepEqual(errors,[]);
    console.log('WAV, transient preset retry and invalid control passed');
  } finally {await browser.close();}
})().catch(err => {console.error(err);process.exitCode=1;});
