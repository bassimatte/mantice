// Run against a static served Pages artifact. Freesound and a fresh GitHub share
// are mocked so validation does not require credentials or publish a preset.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const root=process.env.MANTICE_PAGES_TEST_URL || 'http://127.0.0.1:8916/mantice-runtime2/';
const stockWave='samples/wavetables/triangle-like-morph_triangle-to-big-sine_designed_carvetoy.wav';
(async()=>{
const browser=await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium'});
try {
  const page=await browser.newPage({acceptDownloads:true});
  const errors=[], railway=[];
  let fresh;
  page.on('pageerror',e=>errors.push(e.message));
  const audio=await fs.readFile(stockWave);
  const remote={id:123456,name:'Mock CC0',username:'Dev test',duration:1,
    license:'https://creativecommons.org/publicdomain/zero/1.0/',previews:{'preview-hq-ogg':'https://cdn.freesound.org/previews/example.ogg'}};
  const cors={'access-control-allow-origin':'*','access-control-allow-headers':'authorization'};
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin===new URL(root).origin) return route.continue();
    if(url.hostname.endsWith('.up.railway.app')) railway.push(url.href);
    if(url.hostname==='freesound.org') return route.fulfill({headers:cors,json:{results:[remote]}});
    if(url.hostname==='cdn.freesound.org') return route.fulfill({headers:cors,body:audio});
    if(url.hostname==='raw.githubusercontent.com' && url.pathname.endsWith('/Dev_Fresh_123.json') && fresh) {
      return route.fulfill({headers:cors,json:fresh});
    }
    return route.abort();
  });
  await page.addInitScript(()=>localStorage.setItem('mantice_first_breath_complete_v1','1'));
  await page.goto(root);
  await page.waitForFunction(()=>browserPreset&&currentParams);
  const post=(path,data)=>page.evaluate(([path,body])=>api(path,{method:'POST',body:JSON.stringify(body)}),[path,data]);
  const gen=await post('/api/generate',{mood:'classic',seed:1234});
  assert.equal(gen.ok,true,gen.error);
  gen.params.layers[0].filter_type='formant';
  gen.params.layers[0].filter_vowel='e';
  const cfg=await post('/api/browser-audio/config',gen.params);
  assert.equal(cfg.ok,true,cfg.error);
  assert.equal(cfg.browser_live.initial.layers[0].formants.length,3);
  const mut=await post('/api/mutate',{params:gen.params,amount:.3});
  assert.equal(mut.ok,true,mut.error);
  const exp=await post('/api/export-preset',{params:mut.params});
  assert.equal(exp.ok,true,exp.error);
  const imp=await post('/api/preset/load-yaml',{yaml:exp.yaml});
  assert.equal(imp.ok,true,imp.error);
  const massive=await post('/api/generate',{mood:'massive',seed:42,allowed_types:['fm','subtractive','wavetable','granular']});
  assert.equal(massive.ok,true,massive.error);
  assert.equal(massive.candidates.length,3);
  console.log('Generator, Massive generator, mutation, YAML and structural configuration passed');

  const source=await page.evaluate(async path=>{
    const {importLocalTable,localTableScope}=await import('./browser-audio/pages-local-wavetable.mjs');
    const blob=await (await fetch(path)).blob();
    const imported=await importLocalTable(new File([blob],'test.wav'));
    const scope=await localTableScope(imported.source,2048);
    if(!scope.waveforms.length) throw Error('Empty wavetable scope');
    return imported.source;
  },stockWave);
  await page.reload();
  await page.waitForFunction(()=>browserPreset&&currentParams);
  const local=await page.evaluate(async source=>{
    const patch=allPresets.find(p=>p.name==='Tremor Cartography');
    await loadPreset(patch.path,null,{track:false});
    const params=collectParams();
    const wavetable=params.layers.find(layer=>layer.type==='wavetable');
    wavetable.wavetable_source=source;
    const cfg=await browserCustomConfig(params);
    if(!cfg) return false;
    currentParams=params;
    applyParamsToUI(params);
    await doPreview({seed:41003});
    return true;
  },source);
  assert.equal(local,true);
  await page.waitForFunction(()=>browserSession?.started);
  await page.evaluate(()=>stopAudio());
  console.log('Private wavetable import, scope, recovery and playback passed');

  const sound=await page.evaluate(async ()=>{
    const {setFreesoundToken,searchFreesound,cacheFreesound,readFreesoundSample}=await import('./browser-audio/pages-freesound.mjs');
    setFreesoundToken('mock-token');
    const {results}=await searchFreesound('mock');
    const result=await cacheFreesound(results[0]);
    return [result.filename, (await readFreesoundSample(result.filename)).size];
  });
  assert.match(sound[0],/browser-123456/);
  assert.equal(sound[1],audio.length);
  fresh=gen.params;
  const shared=await page.evaluate(()=>api('/api/load-shared?id=Dev_Fresh_123'));
  assert.equal(shared.ok,true,shared.error);
  assert.equal(shared.browser_live.initial.layers.length,fresh.layers.length);
  assert.deepEqual(errors,[]);
  assert.deepEqual(railway,[]);
  console.log('Freesound browser cache and fresh GitHub link passed without Railway');
} finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
